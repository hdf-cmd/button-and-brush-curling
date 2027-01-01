// tournament.js — the Sheet 3 Championship: a five-rung ladder of rival
// skips. Win and you climb to a sharper skip over a longer match; lose
// and you slip a rung. Season points bank every result (win margin and
// rung both pay), titles count championship wins, and the whole season
// persists in localStorage. Pure logic, no DOM, so the ladder rules are
// unit-tested headlessly; main.js only plays the matches.

export const TOURNAMENT_LADDER = [
  {
    id: 'club-night',
    name: 'Club Night Skip',
    short: 'CLUB NIGHT',
    difficulty: 'amateur',
    ends: 4,
    winPoints: 100,
    blurb: 'A friendly first rung — learn the sheet.',
  },
  {
    id: 'league-captain',
    name: 'League Captain',
    short: 'LEAGUE CAPTAIN',
    difficulty: 'club',
    ends: 4,
    winPoints: 160,
    blurb: 'Guards first, draws behind them.',
  },
  {
    id: 'bonspiel-veteran',
    name: 'Bonspiel Veteran',
    short: 'BONSPIEL VETERAN',
    difficulty: 'club',
    ends: 6,
    winPoints: 240,
    blurb: 'Six ends against a patient tactician.',
  },
  {
    id: 'tour-qualifier',
    name: 'Tour Qualifier',
    short: 'TOUR QUALIFIER',
    difficulty: 'pro',
    ends: 6,
    winPoints: 360,
    blurb: 'Pro weight control, pro take-outs.',
  },
  {
    id: 'sheet3-champion',
    name: 'Sheet 3 Champion',
    short: 'CHAMPIONSHIP',
    difficulty: 'pro',
    ends: 8,
    winPoints: 550,
    blurb: 'Eight ends for the trophy. Hammer matters.',
  },
];

export const CHAMPION_BONUS = 400; // extra points for taking the top rung
export const MARGIN_POINT = 25; // per point of winning margin
export const CONSOLATION_POINTS = 20; // a loss still banks a little season

export function createTournament() {
  return {
    rung: 0, // index into TOURNAMENT_LADDER: your next opponent
    wins: 0,
    losses: 0,
    streak: 0, // consecutive wins right now
    bestStreak: 0,
    points: 0, // season points, never resets
    titles: 0, // championship wins
    bestRung: 0, // highest rung ever reached
    lastResult: null, // summary of the match just finished, for the panel
  };
}

export function currentOpponent(tournament) {
  const rung = Math.max(0, Math.min(TOURNAMENT_LADDER.length - 1, tournament.rung));
  return TOURNAMENT_LADDER[rung];
}

export function isChampionshipMatch(tournament) {
  return tournament.rung >= TOURNAMENT_LADDER.length - 1;
}

// Record a finished championship match. Returns a NEW tournament object
// (the input is left alone) whose lastResult describes what happened:
// points earned, whether you climbed, slipped, or took the title.
export function recordTournamentResult(tournament, yourScore, rivalScore) {
  const next = { ...tournament };
  const opponent = currentOpponent(tournament);
  const won = yourScore > rivalScore;
  const margin = Math.abs(yourScore - rivalScore);
  let earned;
  let outcome;

  if (won) {
    next.wins += 1;
    next.streak += 1;
    next.bestStreak = Math.max(next.bestStreak, next.streak);
    earned = opponent.winPoints + margin * MARGIN_POINT;
    if (isChampionshipMatch(tournament)) {
      // Top rung won: take the title and stay to defend it.
      earned += CHAMPION_BONUS;
      next.titles += 1;
      next.rung = TOURNAMENT_LADDER.length - 1;
      outcome = 'champion';
    } else {
      next.rung = tournament.rung + 1;
      outcome = 'promoted';
    }
  } else {
    next.losses += 1;
    next.streak = 0;
    earned = CONSOLATION_POINTS;
    // Slip one rung, but never below the club-night opener.
    next.rung = Math.max(0, tournament.rung - 1);
    outcome = next.rung < tournament.rung ? 'relegated' : 'held';
  }

  next.points += earned;
  next.bestRung = Math.max(next.bestRung, next.rung);
  next.lastResult = {
    outcome,
    won,
    yourScore,
    rivalScore,
    opponentName: opponent.name,
    pointsEarned: earned,
    nextOpponentName: currentOpponent(next).name,
    rungAfter: next.rung,
  };
  return next;
}

export function tournamentHeadline(tournament) {
  const result = tournament.lastResult;
  if (!result) return 'The Sheet 3 Championship awaits';
  if (result.outcome === 'champion') return 'CHAMPION OF SHEET 3!';
  if (result.outcome === 'promoted') return `Promoted — next: ${result.nextOpponentName}`;
  if (result.outcome === 'relegated') return `Slipped a rung — next: ${result.nextOpponentName}`;
  return `Held your rung — next: ${result.nextOpponentName}`;
}

// Validate a stored season before trusting it (localStorage is userland:
// old versions, hand edits and private-mode junk all land here).
export function sanitizeTournament(raw) {
  const fresh = createTournament();
  if (!raw || typeof raw !== 'object') return fresh;
  const int = (value, fallback, min, max) => {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  fresh.rung = int(raw.rung, 0, 0, TOURNAMENT_LADDER.length - 1);
  fresh.wins = int(raw.wins, 0, 0, 100000);
  fresh.losses = int(raw.losses, 0, 0, 100000);
  fresh.streak = int(raw.streak, 0, 0, 100000);
  fresh.bestStreak = int(raw.bestStreak, fresh.streak, 0, 100000);
  fresh.points = int(raw.points, 0, 0, 100000000);
  fresh.titles = int(raw.titles, 0, 0, 100000);
  fresh.bestRung = int(raw.bestRung, fresh.rung, fresh.rung, TOURNAMENT_LADDER.length - 1);
  return fresh;
}
