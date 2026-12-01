import assert from 'node:assert/strict';
import {
  buildGeneralRankingCsv,
  computeGeneralRanking,
  resolveGeneralWinnerDeclaration,
  sanitizeGeneralRankingSettings,
  type GeneralRankingGamesStatusInput,
} from './generalRanking';
import { DEFAULT_GENERAL_RANKING_SETTINGS } from './games';

const ALL_FINISHED_STATUS: GeneralRankingGamesStatusInput = {
  bingoStatus: 'closed',
  quizStatus: 'closed',
  quizShowRanking: true,
  photosStatus: 'closed',
  photosHasWinner: true,
  photosShowRanking: true,
  correioStatus: 'closed',
  correioHasWinner: true,
  correioShowRanking: true,
  alphabetRoundStatus: 'published',
  alphabetPublishedRoundsCount: 1,
};

function runTests() {
  // 1. Jogo com pontuação máxima 0 não gera NaN nem pontos falsos (normalizado e colocação)
  {
    const participants = [
      { id: 'p1', name: 'Ana', bingoMarkedCount: 3 },
      { id: 'p2', name: 'Bruno', bingoMarkedCount: 4 },
    ];
    for (const method of ['normalized', 'placement'] as const) {
      const out = computeGeneralRanking({
        settings: { ...DEFAULT_GENERAL_RANKING_SETTINGS, method },
        participants,
        bingoWinners: [],
        quizRanking: [],
        photoRanking: [],
        correioRanking: [],
        alphabetCumulativeRanking: [],
        gamesStatus: ALL_FINISHED_STATUS,
      });
      assert.equal(out.isPartial, false);
      assert.equal(out.ranking.length, 2);
      assert.equal(out.ranking[0].total, 0);
      assert.equal(out.ranking[1].total, 0);
      assert.equal(out.ranking[0].perGame.bingo.participated, true);
      assert.equal(out.ranking[0].perGame.bingo.points, 0);
      assert.equal(out.hasAutomaticTieAtFirst, false);
    }
  }

  // 2. Participante que só jogou 1 jogo recebe 0 nos outros e permanece no ranking geral
  {
    const outNorm = computeGeneralRanking({
      settings: {
        ...DEFAULT_GENERAL_RANKING_SETTINGS,
        method: 'normalized',
        weights: { bingo: 1, quiz: 2, photos: 1, correio: 0, alphabet: 1 },
      },
      participants: [
        { id: 'p1', name: 'Carla', bingoMarkedCount: 5 },
        { id: 'p2', name: 'Diego', bingoMarkedCount: 0 }, // só jogou Quiz
      ],
      bingoWinners: [
        {
          id: 'w1',
          roundNumber: 1,
          participantId: 'p1',
          participantName: 'Carla',
          winningLineLabel: 'Linha 1',
          winningLineIndices: [0, 1, 2],
          card: [],
          marked: [0, 1, 2, 4],
          validatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      quizRanking: [
        {
          rank: 1,
          participantId: 'p2',
          name: 'Diego',
          score: 300,
          correctCount: 3,
          answeredCount: 5,
        },
        {
          rank: 2,
          participantId: 'p1',
          name: 'Carla',
          score: 150,
          correctCount: 1,
          answeredCount: 5,
        },
      ],
      photoRanking: [],
      correioRanking: [
        // Correio tem peso 0 => deve ser ignorado no total geral
        {
          rank: 1,
          messageId: 'm1',
          participantId: 'p1',
          authorName: 'Carla',
          content: 'Oi',
          totalScore: 50,
          voteCount: 5,
        },
      ],
      alphabetCumulativeRanking: [],
      gamesStatus: ALL_FINISHED_STATUS,
    });

    const carla = outNorm.ranking.find((e) => e.participantId === 'p1')!;
    const diego = outNorm.ranking.find((e) => e.participantId === 'p2')!;
    assert.ok(carla && diego);
    // Carla: Bingo 100*1 = 100 + Quiz (150/300)*100*2 = 100 + Correio peso 0 = 0 => 200
    assert.equal(carla.total, 200);
    assert.equal(carla.perGame.correio.points, 0);
    // Diego: Bingo 0 + Quiz 100*2 = 200 => 200
    assert.equal(diego.total, 200);
    assert.equal(diego.perGame.bingo.participated, false);
    assert.equal(diego.perGame.bingo.points, 0);
    // Ambos têm 200 pts e 1º lugar (Carla no Bingo, Diego no Quiz),
    // mas Carla tem 2 pódios (1º Bingo + 2º Quiz) contra 1 pódio de Diego -> desempate (2)
    assert.equal(carla.podiums, 2);
    assert.equal(diego.podiums, 1);
    assert.equal(carla.rank, 1);
    assert.equal(diego.rank, 2);
  }

  // 2b. Desempate (3): mesma pontuação total, mesmos 1ºs lugares e pódios -> vence maior nota normalizada no jogo de maior peso
  {
    const outWeight = computeGeneralRanking({
      settings: {
        ...DEFAULT_GENERAL_RANKING_SETTINGS,
        method: 'normalized',
        weights: { bingo: 1, quiz: 2, photos: 1, correio: 1, alphabet: 1 },
      },
      participants: [
        { id: 'p1', name: 'Clara', bingoMarkedCount: 1 },
        { id: 'p2', name: 'Davi', bingoMarkedCount: 0 },
      ],
      bingoWinners: [
        {
          id: 'w1',
          roundNumber: 1,
          participantId: 'p1',
          participantName: 'Clara',
          winningLineLabel: 'Linha 1',
          winningLineIndices: [0, 1, 2],
          card: [],
          marked: [0, 1, 2, 4],
          validatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      quizRanking: [
        { rank: 1, participantId: 'p2', name: 'Davi', score: 200, correctCount: 2, answeredCount: 2 },
        { rank: 2, participantId: 'p1', name: 'Clara', score: 100, correctCount: 1, answeredCount: 2 },
      ],
      photoRanking: [
        // Davi: 0 aqui; Clara: 0 aqui => ambos ficam com 1º lugar=1 e pódio=1...
        // Só que Clara ficou em 2º no Quiz (podium=2)! Então adicionamos alguém em 1º/2º/3º no Quiz e deixamos Clara em 4º no Quiz?
        // Melhor: Davi 1º Quiz (200->200) + Clara 1º Bingo (100) + 1º Fotos (100)...
        // Mais simples: Quiz peso 2 (Davi 200->200, Clara 100->100), Fotos peso 1 (Clara 100->100, Davi 0) —
        // se p3 ficar em 2º e p4 em 3º no Quiz, Clara fica em 4º no Quiz (sem pódio no Quiz!), aí:
        // Clara: 1º Fotos (100) + 4º Quiz (100) = 200, 1 primeiro lugar, 1 pódio, Quiz norm = 50%
        // Davi: 1º Quiz (200) = 200, 1 primeiro lugar, 1 pódio, Quiz norm = 100% -> Davi vence!
        { rank: 1, participantId: 'p1', participantName: 'Clara', photoCount: 1, totalScore: 10, totalVotes: 1, bestPhotoScore: 10, photos: [] },
      ],
      correioRanking: [],
      alphabetCumulativeRanking: [],
      gamesStatus: ALL_FINISHED_STATUS,
    });
    // Recriar com p3 e p4 no Quiz para testar empate exato em 1ºs e pódios:
    const outWeightExact = computeGeneralRanking({
      settings: {
        ...DEFAULT_GENERAL_RANKING_SETTINGS,
        method: 'normalized',
        weights: { bingo: 1, quiz: 2, photos: 1, correio: 1, alphabet: 1 },
      },
      participants: [
        { id: 'p1', name: 'Clara' },
        { id: 'p2', name: 'Davi' },
        { id: 'p3', name: 'OutroA' },
        { id: 'p4', name: 'OutroB' },
      ],
      bingoWinners: [],
      quizRanking: [
        { rank: 1, participantId: 'p2', name: 'Davi', score: 200, correctCount: 4, answeredCount: 4 },
        { rank: 2, participantId: 'p3', name: 'OutroA', score: 150, correctCount: 3, answeredCount: 4 },
        { rank: 3, participantId: 'p4', name: 'OutroB', score: 120, correctCount: 2, answeredCount: 4 },
        { rank: 4, participantId: 'p1', name: 'Clara', score: 100, correctCount: 2, answeredCount: 4 },
      ],
      photoRanking: [
        { rank: 1, participantId: 'p1', participantName: 'Clara', photoCount: 1, totalScore: 10, totalVotes: 1, bestPhotoScore: 10, photos: [] },
      ],
      correioRanking: [],
      alphabetCumulativeRanking: [],
      gamesStatus: ALL_FINISHED_STATUS,
    });
    const davi = outWeightExact.ranking.find((e) => e.participantId === 'p2')!;
    const clara = outWeightExact.ranking.find((e) => e.participantId === 'p1')!;
    assert.ok(outWeight.ranking.length === 2);
    assert.equal(davi.total, 200);
    assert.equal(clara.total, 200);
    assert.equal(davi.firstPlaces, 1);
    assert.equal(clara.firstPlaces, 1);
    assert.equal(davi.podiums, 1);
    assert.equal(clara.podiums, 1);
    assert.equal(davi.highestWeightNormalizedScore, 100);
    assert.equal(clara.highestWeightNormalizedScore, 50);
    assert.equal(davi.rank, 1);
    assert.equal(clara.rank, 2);
  }

  // 3. Desempate estrito por quantidade de 1ºs lugares (criterio 1 antes de pódios e peso)
  {
    const out = computeGeneralRanking({
      settings: {
        ...DEFAULT_GENERAL_RANKING_SETTINGS,
        method: 'normalized',
      },
      participants: [
        { id: 'p1', name: 'Eva', bingoMarkedCount: 2 },
        { id: 'p2', name: 'Fábio', bingoMarkedCount: 2 },
        { id: 'p3', name: 'Gabi', bingoMarkedCount: 0 },
      ],
      bingoWinners: [],
      // Eva: 100 no Quiz (1º) + 50 nas Fotos (2º) => 100 + 50 = 150
      // Fábio: 50 no Quiz (2º) + 100 nas Fotos (1º)... empate se só 2 jogos; adicionemos Correio:
      // Fábio: 50 Quiz (2º) + 50 Fotos (2º) + 50 Correio (2º) vs Eva: 100 Quiz (1º) + 50 Fotos (2º) + 0 Correio
      // Vamos ajustar pontuações para ambos somarem exatos 150 pts com pesos iguais:
      // Fotos max=200 => 100 pts normalizado=50
      // Correio max=200 => 100 pts normalizado=50
      // Eva: Quiz 200/200 (100) [1º] + Fotos 100/200 (50) [2º] + Correio 0 = 150 (firstPlaces=1, podiums=2)
      // Fábio: Quiz 100/200 (50) [2º] + Fotos 100/200 (50) [2º] + Correio 100/200 (50) [2º] + outro 200 max Correio...
      // Com Correio max=200 para ter alguém em 1º no Correio:
      quizRanking: [
        { rank: 1, participantId: 'p1', name: 'Eva', score: 200, correctCount: 2, answeredCount: 2 },
        { rank: 2, participantId: 'p2', name: 'Fábio', score: 100, correctCount: 1, answeredCount: 2 },
      ],
      photoRanking: [
        { rank: 1, participantId: 'p3', participantName: 'Gabi', photoCount: 1, totalScore: 200, totalVotes: 20, bestPhotoScore: 200, photos: [] },
        { rank: 2, participantId: 'p1', participantName: 'Eva', photoCount: 1, totalScore: 100, totalVotes: 10, bestPhotoScore: 100, photos: [] },
        { rank: 2, participantId: 'p2', participantName: 'Fábio', photoCount: 1, totalScore: 100, totalVotes: 10, bestPhotoScore: 100, photos: [] },
      ],
      correioRanking: [
        { rank: 1, messageId: 'm3', participantId: 'p3', authorName: 'Gabi', content: 'A', totalScore: 200, voteCount: 20 },
        { rank: 2, messageId: 'm2', participantId: 'p2', authorName: 'Fábio', content: 'B', totalScore: 100, voteCount: 10 },
      ],
      alphabetCumulativeRanking: [],
      gamesStatus: ALL_FINISHED_STATUS,
    });

    const gabi = out.ranking.find((e) => e.participantId === 'p3')!;
    const eva = out.ranking.find((e) => e.participantId === 'p1')!;
    const fabio = out.ranking.find((e) => e.participantId === 'p2')!;

    assert.equal(gabi.total, 200);
    assert.equal(eva.total, 150);
    assert.equal(fabio.total, 150);
    assert.equal(eva.firstPlaces, 1);
    assert.equal(fabio.firstPlaces, 0);
    assert.equal(gabi.rank, 1);
    assert.equal(eva.rank, 2);
    assert.equal(fabio.rank, 3);
  }

  // 4. Empate real no 1º lugar (ranking de competição 1, 1, 3) + snapshot imutável
  {
    const out = computeGeneralRanking({
      settings: { ...DEFAULT_GENERAL_RANKING_SETTINGS, method: 'placement' },
      participants: [
        { id: 'zoe', name: 'Zoe', bingoMarkedCount: 0 },
        { id: 'ana', name: 'Ana', bingoMarkedCount: 0 },
        { id: 'bia', name: 'Bia', bingoMarkedCount: 0 },
        { id: 'leo', name: 'Léo', bingoMarkedCount: 1 }, // marcou Bingo (participou com 0 pts)
      ],
      bingoWinners: [
        {
          id: 'wb',
          roundNumber: 1,
          participantId: 'bia',
          participantName: 'Bia',
          winningLineLabel: 'Linha',
          winningLineIndices: [0, 1, 2],
          card: [],
          marked: [0, 1, 2, 4],
          validatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      quizRanking: [
        { rank: 1, participantId: 'zoe', name: 'Zoe', score: 100, correctCount: 1, answeredCount: 1 },
        { rank: 1, participantId: 'ana', name: 'Ana', score: 100, correctCount: 1, answeredCount: 1 },
        { rank: 3, participantId: 'leo', name: 'Léo', score: 0, correctCount: 0, answeredCount: 1 },
      ],
      photoRanking: [],
      correioRanking: [],
      alphabetCumulativeRanking: [],
      gamesStatus: {
        ...ALL_FINISHED_STATUS,
        quizStatus: 'open', // 1 jogo habilitado ainda aberto => parcial
      },
    });

    assert.equal(out.isPartial, true);
    assert.equal(out.hasAutomaticTieAtFirst, true);
    assert.deepEqual(new Set(out.tiedFirstPlaceIds), new Set(['ana', 'zoe', 'bia']));

    const ana = out.ranking.find((e) => e.participantId === 'ana')!;
    const zoe = out.ranking.find((e) => e.participantId === 'zoe')!;
    const bia = out.ranking.find((e) => e.participantId === 'bia')!;
    const leo = out.ranking.find((e) => e.participantId === 'leo')!;

    assert.equal(ana.rank, 1);
    assert.equal(zoe.rank, 1);
    assert.equal(bia.rank, 1);
    // Todos têm 10 pontos (Ana e Zoe 1º no Quiz, Bia 1º no Bingo) => Léo fica em 4º!
    assert.equal(leo.rank, 4);
    // Léo participou do Bingo (0 pts -> 1 pt) e do Quiz (0 pts -> 1 pt) => total 2 pts
    assert.equal(leo.total, 2);

    const declarationTie = resolveGeneralWinnerDeclaration({
      computed: out,
      tieBreakerRule: 'none',
    });
    assert.equal(declarationTie.isTie, true);
    assert.equal(declarationTie.winners.length, 3);
    assert.equal(declarationTie.isPartial, true);

    const declarationManual = resolveGeneralWinnerDeclaration({
      computed: out,
      tieBreakerRule: 'manual',
      manualParticipantIds: ['zoe'],
    });
    assert.equal(declarationManual.isTie, false);
    assert.equal(declarationManual.winners.length, 1);
    assert.equal(declarationManual.winners[0].participantId, 'zoe');

    const csv = buildGeneralRankingCsv(out.ranking, out.games);
    assert.ok(csv.includes('Participante'));
    assert.ok(csv.includes('Zoe'));
  }

  // 5. Sanitização de pesos (passo 0.5, faixa 0..3)
  {
    const s = sanitizeGeneralRankingSettings({
      method: 'placement',
      bingoPointsPerWin: 150,
      weights: {
        bingo: 2.3, // -> 2.5
        quiz: 5, // -> 3
        photos: -1, // -> 0
        correio: 1.25, // -> 1.5
        alphabet: 0.5,
      },
      published: true,
      includedGames: {
        bingo: true,
        quiz: true,
        photos: false,
        correio: true,
        alphabet: true,
      },
    });
    assert.equal(s.weights.bingo, 2.5);
    assert.equal(s.weights.quiz, 3);
    assert.equal(s.weights.photos, 0);
    assert.equal(s.weights.correio, 1.5);
    assert.equal(s.bingoPointsPerWin, 150);
    assert.equal(s.published, true);
  }

  console.log('Todos os testes de Ranking Geral passaram com sucesso!');
}

runTests();
