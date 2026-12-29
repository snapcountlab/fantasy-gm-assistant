// app.js — Fantasy GM Assistant
// Ticket 1: score parser + deterministic stats engine.
// Every number shown to the user is calculated here in plain JavaScript,
// so the app can never "make up" a stat.

// The smallest number of valid weeks we need. With only 1 score there is
// no "spread" to measure, so floor/ceiling/consistency would be meaningless.
const MIN_WEEKS = 2;

// Turns messy text like "10, abc, , 20, 15" into a clean array [10, 20, 15].
// We split on commas AND spaces, and keep only pieces that are real
// numbers. Junk like "abc" or empty slots is quietly skipped so the app
// never crashes on a typo.
// Splitting on spaces too means "10 20 30" works, and "14.2 pts" becomes
// two pieces, "14.2" (kept) and "pts" (skipped), so scores copied from
// fantasy apps just work.
function parseScores(text) {
  // If someone passes nothing (or not text), treat it as "no scores".
  if (typeof text !== "string") {
    return [];
  }

  // /[,\s]+/ is a "regular expression", a pattern for matching text.
  // It means "one or more commas or whitespace characters in a row".
  const pieces = text.split(/[,\s]+/);
  const scores = [];

  for (const piece of pieces) {
    const trimmed = piece.trim();

    // An empty slot (",," or a trailing comma) is not a score.
    if (trimmed === "") {
      continue;
    }

    // Number("12abc") gives NaN, unlike parseFloat("12abc") which gives 12.
    // We want the strict version so half-typos don't sneak in as real data.
    const value = Number(trimmed);

    // Number.isFinite rejects NaN and Infinity in one check.
    if (Number.isFinite(value)) {
      scores.push(value);
    }
  }

  return scores;
}

// Adds every score together and divides by how many there are.
function average(scores) {
  let total = 0;
  for (const score of scores) {
    total += score;
  }
  return total / scores.length;
}

// Population standard deviation: "how far, on average, does a week land
// from the player's average?" Small = steady, big = boom-or-bust.
// Steps:
//   1. find the average
//   2. for each week, measure the distance from the average and square it
//      (squaring makes every distance positive and punishes big misses more)
//   3. average those squared distances (this is called the "variance")
//   4. take the square root to get back to normal fantasy-point units
function standardDeviation(scores) {
  const mean = average(scores);

  let squaredDistanceTotal = 0;
  for (const score of scores) {
    const distance = score - mean;
    squaredDistanceTotal += distance * distance;
  }

  const variance = squaredDistanceTotal / scores.length;
  return Math.sqrt(variance);
}

// Coefficient of variation: stdDev divided by average.
// It turns "spread" into a percentage of the player's normal output,
// so a 20-point player and a 10-point player can be compared fairly.
// If the average is 0 we return 0, because dividing by 0 breaks the math.
function coefficientOfVariation(stdDev, mean) {
  if (mean === 0) {
    return 0;
  }
  return stdDev / mean;
}

// The main function the rest of the app will call.
// Takes the raw text the user typed and returns either:
//   { ok: true,  stats: { count, average, floor, ceiling, stdDev, cv } }
//   { ok: false, error: "friendly message" }
// Returning an error object (instead of throwing) means the page can show
// a helpful message rather than NaN or a crash.
function calculateStats(text) {
  const scores = parseScores(text);

  if (scores.length < MIN_WEEKS) {
    return {
      ok: false,
      error:
        "Please enter at least " + MIN_WEEKS + " weekly scores separated by commas " +
        "(for example: 12, 8.5, 20, 15). We found " + scores.length + ".",
    };
  }

  const mean = average(scores);
  const stdDev = standardDeviation(scores);

  return {
    ok: true,
    stats: {
      count: scores.length,
      average: mean,
      floor: Math.min(...scores),   // "..." spreads the array into separate arguments
      ceiling: Math.max(...scores),
      stdDev: stdDev,
      cv: coefficientOfVariation(stdDev, mean),
    },
  };
}

// ---------------------------------------------------------------------------
// Ticket 3: rule-based analyst verdict
// Turns the calculated numbers into a short recommendation using plain
// if/else rules. It only quotes numbers that calculateStats produced. It
// never invents stats or outside NFL facts, so the advice is always honest.
// ---------------------------------------------------------------------------

// If two floors (or ceilings) are within this many points, we call it a tie,
// because half a point is just noise, not a real difference.
const TIE_MARGIN = 0.5;

// Rounds to 2 decimals for the verdict sentences, e.g. 11.8 -> "11.80".
function round2(value) {
  return value.toFixed(2);
}

// Decides who wins and why, but doesn't write any sentences yet.
// Returns { winner, loser, reason } or null if the players are identical
// on every rule. Keeping "decide" separate from "write" keeps each part small.
//
// "a" and "b" each look like { player, stats } so the winner's name, note
// and numbers travel together.
function pickWinner(a, b, goal) {
  if (goal === "floor") {
    // Rule 1: higher floor (best "worst week") wins.
    const floorGap = a.stats.floor - b.stats.floor;
    if (Math.abs(floorGap) > TIE_MARGIN) {
      return floorGap > 0
        ? { winner: a, loser: b, reason: "floor" }
        : { winner: b, loser: a, reason: "floor" };
    }
  } else {
    // Goal is "ceiling". Rule 1: higher ceiling (best week) wins.
    const ceilingGap = a.stats.ceiling - b.stats.ceiling;
    if (Math.abs(ceilingGap) > TIE_MARGIN) {
      return ceilingGap > 0
        ? { winner: a, loser: b, reason: "ceiling" }
        : { winner: b, loser: a, reason: "ceiling" };
    }
  }

  // Tiebreak for both goals: higher average.
  // Why average before consistency? If two worst weeks are about equal,
  // the extra "swing" of the higher-average player is all upside, not risk.
  if (a.stats.average !== b.stats.average) {
    return a.stats.average > b.stats.average
      ? { winner: a, loser: b, reason: "average" }
      : { winner: b, loser: a, reason: "average" };
  }

  // Last tiebreak, for Safe Floor only: lower standard deviation wins
  // (more consistent), since floor and average are both tied.
  if (goal === "floor" && a.stats.stdDev !== b.stats.stdDev) {
    return a.stats.stdDev < b.stats.stdDev
      ? { winner: a, loser: b, reason: "consistency" }
      : { winner: b, loser: a, reason: "consistency" };
  }

  // Every rule came out even.
  return null;
}

// Writes the sentence that explains WHY the winner won.
function explainReason(winner, loser, reason, goal) {
  const w = winner.player.name;
  const l = loser.player.name;
  const ws = winner.stats;
  const ls = loser.stats;

  if (reason === "floor") {
    return w + "'s worst week was " + round2(ws.floor) + " points, compared to " +
      round2(ls.floor) + " for " + l + ".";
  }
  if (reason === "ceiling") {
    return w + "'s best week was " + round2(ws.ceiling) + " points, compared to " +
      round2(ls.ceiling) + " for " + l + ".";
  }
  if (reason === "consistency") {
    return "Their floors and averages are tied, so the tiebreaker is consistency: " + w + "'s scores swing by " +
      round2(ws.stdDev) + " points vs. " + round2(ls.stdDev) + " for " + l + ".";
  }
  // reason === "average": say which number was tied, based on the goal.
  const tiedNumber = goal === "floor"
    ? "worst weeks are nearly tied (" + round2(ws.floor) + " vs. " + round2(ls.floor) + ")"
    : "best weeks are nearly tied (" + round2(ws.ceiling) + " vs. " + round2(ls.ceiling) + ")";
  return "Their " + tiedNumber + ", so the tiebreaker is average: " + w +
    " scores " + round2(ws.average) + " points a week vs. " + round2(ls.average) +
    " for " + l + ".";
}

// Writes the sentence saying whether the winner is the steady one or the
// risky one, so the user knows what kind of week to expect.
// floorsTied is true when the floors were about equal, which means any
// extra swing from the winner can only go UP from that floor.
function describeConsistency(winner, loser, floorsTied) {
  const w = winner.player.name;
  const wSwing = round2(winner.stats.stdDev);
  const lSwing = round2(loser.stats.stdDev);

  if (winner.stats.stdDev < loser.stats.stdDev) {
    return w + " is also the steadier option (scores swing by " + wSwing +
      " points a week vs. " + lSwing + ").";
  }
  if (winner.stats.stdDev > loser.stats.stdDev && floorsTied) {
    return w + " swings more (" + wSwing + " points a week vs. " + lSwing +
      "), but with the same worst week, that swing is mostly upside.";
  }
  if (winner.stats.stdDev > loser.stats.stdDev) {
    return "Heads up: " + w + " is the more boom-or-bust player (scores swing by " +
      wSwing + " points a week vs. " + lSwing + "), so expect some risk.";
  }
  return "Both players are equally consistent (scores swing by " + wSwing + " points a week).";
}

// ---------------------------------------------------------------------------
// Ticket 6: injury-aware matchup notes
// Reads the user's own matchup note for injury words. This still invents no
// facts: it only reacts to what the user typed.
// ---------------------------------------------------------------------------

// True if "word" appears in "text" as a whole word.
// \b means "word boundary", so "ir" matches "on IR" but NOT "first",
// and "injured" matches "injured ankle" but NOT "uninjured".
function hasWord(text, word) {
  return new RegExp("\\b" + word + "\\b").test(text);
}

// Returns "out", "questionable" or "healthy" based on a matchup note.
function detectInjuryStatus(note) {
  let text = note.toLowerCase().trim();

  // "Healthy scratch" is NFL slang for a player who is healthy but NOT
  // playing, so it means out, even though it contains the word "healthy".
  if (text.includes("healthy scratch")) {
    return "out";
  }

  // If the note says the player is fine, trust that first.
  // e.g. "was questionable, now cleared" or "healthy after bye".
  if (hasWord(text, "healthy") || hasWord(text, "cleared")) {
    return "healthy";
  }

  // Remove negated phrases so "not injured" doesn't match "injured".
  const notInjuryPhrases = ["not injured", "no injury", "no injuries"];
  for (const phrase of notInjuryPhrases) {
    text = text.split(phrase).join(" ");
  }

  // Check "out" words before "questionable" words, because out is worse.
  // The plain word "out" is NOT on this list on purpose: in football talk it
  // shows up all the time ("out wide", "out route", "shut out"), so it
  // caused false alarms. The "Out / Injured" tag still works, because it
  // contains "injured".
  const outWords = ["ir", "inactive", "injured"];
  for (const word of outWords) {
    if (hasWord(text, word)) {
      return "out";
    }
  }

  const questionableWords = ["questionable", "gtd", "game-time", "game time", "limited", "banged up"];
  for (const word of questionableWords) {
    if (hasWord(text, word)) {
      return "questionable";
    }
  }

  return "healthy";
}

// Builds the verdict when exactly one player is flagged as out.
// "available" and "outPlayer" each look like { player, stats }.
function injuryVerdict(available, outPlayer, statsPick, goalText) {
  const name = available.player.name;
  const sentences = [
    goalText + " Start " + name + ".",
    "Your matchup note flags " + outPlayer.player.name + " as out or injured, so " +
      name + " is the only safe start.",
  ];

  // Be honest about what the numbers alone would have said.
  if (statsPick !== null && statsPick.winner === outPlayer) {
    sentences.push("That's true even though " + outPlayer.player.name +
      "'s past numbers were stronger for this goal.");
  } else {
    sentences.push(name + " was also the better pick on the numbers.");
  }
  return sentences;
}

// The heads-up sentence for a recommended player who might not play.
function questionableWarning(name) {
  return "Heads up: your note says " + name + " is questionable or limited, " +
    "so double-check their status before kickoff.";
}

// Main verdict function. Returns 2-4 sentences as one string.
// goal is "floor" or "ceiling" (the value of the radio button).
function generateVerdict(playerA, playerB, statsA, statsB, goal) {
  const a = { player: playerA, stats: statsA };
  const b = { player: playerB, stats: statsB };
  const goalText = goal === "floor" ? "Need a safe floor?" : "Need a boom ceiling?";

  // Ticket 6: check both notes for injuries BEFORE trusting the stats,
  // because a great player who isn't playing scores 0.
  const statusA = detectInjuryStatus(playerA.note);
  const statusB = detectInjuryStatus(playerB.note);

  const result = pickWinner(a, b, goal);

  // Both out: don't pick one, point the user to waivers instead.
  if (statusA === "out" && statusB === "out") {
    return goalText + " Your notes flag both " + playerA.name + " and " + playerB.name +
      " as out or injured, so neither is a safe start. Look for a healthy option on waivers instead.";
  }

  // Exactly one out: recommend the other player, whatever the stats say.
  if (statusA === "out" || statusB === "out") {
    const available = statusA === "out" ? b : a;
    const outPlayer = statusA === "out" ? a : b;
    const sentences = injuryVerdict(available, outPlayer, result, goalText);
    const availableStatus = statusA === "out" ? statusB : statusA;
    if (availableStatus === "questionable") {
      sentences.push(questionableWarning(available.player.name));
    }
    return sentences.join(" ");
  }

  // Identical numbers: be honest instead of pretending one is better.
  if (result === null) {
    return goalText + " This one is too close to call: both players have the same " +
      "floor, ceiling and average in the weeks you entered. Go with the better matchup.";
  }

  const sentences = [
    goalText + " Start " + result.winner.player.name + ".",
    explainReason(result.winner, result.loser, result.reason, goal),
  ];

  // If consistency was already the tiebreaker, the reason sentence covered
  // it, so we skip this one to avoid saying the same thing twice.
  if (result.reason !== "consistency") {
    const floorsTied = goal === "floor" && result.reason === "average";
    sentences.push(describeConsistency(result.winner, result.loser, floorsTied));
  }

  // Ticket 6: if the pick might not play, warn instead of echoing the note.
  const winnerStatus = result.winner === a ? statusA : statusB;
  if (winnerStatus === "questionable") {
    sentences.push(questionableWarning(result.winner.player.name));
  } else if (result.winner.player.note !== "") {
    // Mention the winner's matchup note if they gave one. We just repeat what
    // the user typed. We don't try to judge it, because we have no data on it.
    sentences.push("Your matchup note for " + result.winner.player.name + ": \"" +
      result.winner.player.note + "\".");
  }

  return sentences.join(" ");
}

// ---------------------------------------------------------------------------
// Console tests
// These don't run automatically, so visitors get a clean Console.
// To run them: open the site in Chrome, press F12, click Console, type
// runTests() and press Enter. Every line should say PASS. You can also
// call calculateStats("...") yourself to try your own inputs.
// ---------------------------------------------------------------------------

// Decimals can be off by a tiny amount (0.1 + 0.2 = 0.30000000000000004),
// so we compare numbers "close enough" instead of exactly equal.
function isClose(a, b) {
  return Math.abs(a - b) < 0.0001;
}

// Checks one test case and prints PASS or FAIL with details.
function check(name, condition, details) {
  if (condition) {
    console.log("PASS: " + name);
  } else {
    console.error("FAIL: " + name, details);
  }
  return condition;
}

function runTests() {
  console.log("--- Running stats engine tests ---");
  let passed = 0;
  let total = 0;

  function test(name, condition, details) {
    total++;
    if (check(name, condition, details)) {
      passed++;
    }
  }

  // 1. Clean input: 10, 20, 30 -> avg 20, stdDev sqrt(200/3) ≈ 8.165
  const clean = calculateStats("10, 20, 30");
  test(
    "clean input",
    clean.ok &&
      clean.stats.count === 3 &&
      isClose(clean.stats.average, 20) &&
      clean.stats.floor === 10 &&
      clean.stats.ceiling === 30 &&
      isClose(clean.stats.stdDev, Math.sqrt(200 / 3)) &&
      isClose(clean.stats.cv, Math.sqrt(200 / 3) / 20),
    clean
  );

  // 2. Messy input from the PRD: junk and blanks are skipped.
  const messy = calculateStats("10, abc, , 20, 15");
  test(
    "messy input skips junk",
    messy.ok && messy.stats.count === 3 && isClose(messy.stats.average, 15),
    messy
  );

  // 3. Trailing comma and extra spaces.
  const trailing = calculateStats("  12.5 ,8,  ");
  test(
    "trailing comma and spaces",
    trailing.ok && trailing.stats.count === 2 && trailing.stats.floor === 8,
    trailing
  );

  // 4. All junk -> friendly error, not a crash.
  const junk = calculateStats("abc, xyz");
  test("all junk gives friendly error", !junk.ok && typeof junk.error === "string", junk);

  // 5. Only one number -> friendly error.
  const one = calculateStats("15");
  test("one score gives friendly error", !one.ok, one);

  // 6. Empty or missing input -> friendly error.
  test("empty input gives friendly error", !calculateStats("").ok);
  test("missing input gives friendly error", !calculateStats(undefined).ok);

  // 7. All zeros -> cv is 0 instead of NaN (no divide-by-zero).
  const zeros = calculateStats("0, 0, 0");
  test("all zeros gives cv of 0", zeros.ok && zeros.stats.cv === 0 && zeros.stats.stdDev === 0, zeros);

  // 8. Negative scores are real in fantasy (fumbles, INTs), so we keep them.
  const negative = calculateStats("-2, 10, 4");
  test("negative scores are kept", negative.ok && negative.stats.floor === -2 && negative.stats.count === 3, negative);

  // 9. Half-typos like "12abc" are rejected, not read as 12.
  const halfTypo = calculateStats("12abc, 10, 20");
  test("half-typo is skipped", halfTypo.ok && halfTypo.stats.count === 2, halfTypo);

  // 10. Scores copied from a fantasy app with "pts" attached.
  const withPts = calculateStats("14.2 pts, 9.8 pts");
  test("'pts' labels are ignored", withPts.ok && withPts.stats.count === 2 && isClose(withPts.stats.average, 12), withPts);

  // 11. Spaces instead of commas.
  const spaces = calculateStats("10 20 30");
  test("space-separated scores work", spaces.ok && spaces.stats.count === 3, spaces);

  // 12. Symbols stuck to numbers are still treated as typos.
  const symbols = calculateStats("10!, 20, $15");
  test("symbols stuck to numbers are skipped", !symbols.ok, symbols);

  // Verdict tests use the "Try Example" players.
  const steady = { name: "Steady RB", note: "Good workload" };
  const boom = { name: "Boom/Bust WR", note: "" };
  const steadyStats = calculateStats("12.4, 14.1, 11.8, 13.5, 12.9").stats;
  const boomStats = calculateStats("4.2, 26.8, 5.5, 22.1, 7.0").stats;

  // 13. Safe floor goal picks the steady player.
  const floorVerdict = generateVerdict(steady, boom, steadyStats, boomStats, "floor");
  test("floor goal picks higher floor", floorVerdict.includes("Start Steady RB"), floorVerdict);

  // 14. Boom ceiling goal picks the boom player, and warns about risk.
  const ceilingVerdict = generateVerdict(steady, boom, steadyStats, boomStats, "ceiling");
  test(
    "ceiling goal picks higher ceiling",
    ceilingVerdict.includes("Start Boom/Bust WR") && ceilingVerdict.includes("boom-or-bust"),
    ceilingVerdict
  );

  // 15. Order of players doesn't change the answer.
  const swapped = generateVerdict(boom, steady, boomStats, steadyStats, "floor");
  test("swapping A and B gives same pick", swapped.includes("Start Steady RB"), swapped);

  // 16. Floors within 0.5 -> higher average wins (S's bug report).
  const tieA = calculateStats("10, 10, 10").stats;   // floor 10, avg 10
  const tieB = calculateStats("10.3, 20, 30").stats; // floor 10.3, avg 20.1
  const tieVerdict = generateVerdict(steady, boom, tieA, tieB, "floor");
  test("floor tie uses average first", tieVerdict.includes("Start Boom/Bust WR") && tieVerdict.includes("tiebreaker is average") && tieVerdict.includes("mostly upside"), tieVerdict);

  // 17. Floors AND averages tied -> more consistent player wins.
  const evenA = calculateStats("10, 20").stats;     // floor 10, avg 15, swing 5
  const evenB = calculateStats("10, 15, 20").stats; // floor 10, avg 15, swing 4.08
  const evenVerdict = generateVerdict(steady, boom, evenA, evenB, "floor");
  test("floor + average tie uses consistency", evenVerdict.includes("Start Boom/Bust WR") && evenVerdict.includes("tiebreaker is consistency"), evenVerdict);

  // 18. Identical players -> honest "too close to call".
  const same = generateVerdict(steady, boom, steadyStats, steadyStats, "ceiling");
  test("identical players are too close to call", same.includes("too close to call"), same);

  // 19. Numbers are quoted with 2 decimals.
  test("verdict uses 2 decimals", floorVerdict.includes("11.80") && floorVerdict.includes("4.20"), floorVerdict);

  // 20-28. Injury detection (Ticket 6).
  test("'Out / Injured' tag is out", detectInjuryStatus("Deep threat, Out / Injured") === "out");
  test("typed 'out' alone is ignored", detectInjuryStatus("ruled out, goes out wide") === "healthy");
  test("'on IR' is out", detectInjuryStatus("placed on IR") === "out");
  test("'GTD' is questionable", detectInjuryStatus("GTD - hamstring") === "questionable");
  test("'not injured' is healthy", detectInjuryStatus("not injured, full practice") === "healthy");
  test("'cleared' beats questionable", detectInjuryStatus("was questionable, now cleared") === "healthy");
  test("'about'/'route' are not 'out'", detectInjuryStatus("about 8 targets, great route runner") === "healthy");
  test("'first' is not 'ir'", detectInjuryStatus("first game vs. rival") === "healthy");
  test("'healthy scratch' is out", detectInjuryStatus("healthy scratch last week") === "out");
  test("empty note is healthy", detectInjuryStatus("") === "healthy");
  test("'lines up out wide' is healthy", detectInjuryStatus("lines up out wide") === "healthy");
  test("'runs out of the slot' is healthy", detectInjuryStatus("runs out of the slot vs. zone") === "healthy");
  test("football phrase + real injury is still out", detectInjuryStatus("plays out wide, injured ankle") === "out");

  // 29. Stronger player is out -> pick the other one and say why.
  const outBoom = { name: "Boom/Bust WR", note: "Out / Injured" };
  const outVerdict = generateVerdict(steady, outBoom, steadyStats, boomStats, "ceiling");
  test(
    "out player is never recommended",
    outVerdict.includes("Start Steady RB") && outVerdict.includes("even though Boom/Bust WR"),
    outVerdict
  );

  // 30. Both out -> no pick, suggest waivers.
  const outSteady = { name: "Steady RB", note: "on IR" };
  const bothOut = generateVerdict(outSteady, outBoom, steadyStats, boomStats, "floor");
  test("both out suggests waivers", bothOut.includes("waivers") && !bothOut.includes("Start"), bothOut);

  // 31. Questionable winner keeps the pick but gets a heads-up.
  const gtdSteady = { name: "Steady RB", note: "GTD" };
  const gtdVerdict = generateVerdict(gtdSteady, boom, steadyStats, boomStats, "floor");
  test(
    "questionable winner gets a heads-up",
    gtdVerdict.includes("Start Steady RB") && gtdVerdict.includes("before kickoff"),
    gtdVerdict
  );

  // Range bar position math (Ticket 7).
  test("scale: min is 0%", percentOnScale(4, 4, 24) === 0);
  test("scale: max is 100%", percentOnScale(24, 4, 24) === 100);
  test("scale: middle is 50%", percentOnScale(14, 4, 24) === 50);
  test("scale: no range is centered, not NaN", percentOnScale(10, 10, 10) === 50);
  test("scale: negative scores work", percentOnScale(0, -10, 10) === 50);

  // AI payload (V2.0): exact numbers and the injury tag are packaged.
  const payload = buildAIPayload(gtdSteady, outBoom, steadyStats, boomStats, "floor", floorVerdict);
  test(
    "AI payload carries exact stats and injury status",
    payload.players[0].stats.floor === steadyStats.floor &&
      payload.players[0].injuryStatus === "questionable" &&
      payload.players[1].injuryStatus === "out" &&
      payload.baselineVerdict === floorVerdict,
    payload
  );
  test("AI payload knows the verdict's pick", payload.recommendedPlayer === "Steady RB", payload);

  console.log("--- " + passed + " of " + total + " tests passed ---");
  return passed === total;
}


// ---------------------------------------------------------------------------
// Ticket 2: page wiring ("DOM" code)
// The DOM (Document Object Model) is how JavaScript sees the HTML page:
// every box and button becomes an object we can read from or write to.
// Everything below only moves data between the page and calculateStats.
// None of it does math.
// ---------------------------------------------------------------------------

// Example players for the "Try Example" button: one steady, one boom-or-bust,
// so a new visitor instantly sees a clear contrast.
const EXAMPLE_PLAYERS = {
  A: {
    name: "Steady RB",
    scores: "12.4, 14.1, 11.8, 13.5, 12.9",
    note: "Good workload, safe matchup",
  },
  B: {
    name: "Boom/Bust WR",
    scores: "4.2, 26.8, 5.5, 22.1, 7.0",
    note: "Deep threat vs. weak secondary",
  },
};

// Rounds a number to 1 decimal place for display only.
// The math above stays exact; we only tidy it up when showing it.
function formatNumber(value) {
  return value.toFixed(1);
}

// Reads one player's three inputs. "letter" is "A" or "B", which matches
// the ids in index.html (for example "name-A" and "scores-B").
function readPlayerInput(letter) {
  const name = document.getElementById("name-" + letter).value.trim();
  return {
    // If the name box is blank, fall back to "Player A" / "Player B".
    name: name === "" ? "Player " + letter : name,
    scores: document.getElementById("scores-" + letter).value,
    note: document.getElementById("note-" + letter).value.trim(),
  };
}

// Finds which goal radio button is checked and returns its label text.
function readGoal() {
  const checked = document.querySelector('input[name="goal"]:checked');
  // The label sits right around the radio button in index.html.
  return checked.parentElement.textContent.trim();
}

// Returns the goal as a short code, "floor" or "ceiling" (the radio
// button's value), which is what generateVerdict's if/else checks.
function readGoalValue() {
  return document.querySelector('input[name="goal"]:checked').value;
}

// Empties the verdict and the stats. The #verdict and #player-stats boxes
// themselves stay on the page; only what's inside them is removed.
function clearResults() {
  document.getElementById("verdict").replaceChildren();
  document.getElementById("player-stats").replaceChildren();
  clearAI(); // V2.0: an old AI answer must never sit under new results
}

// Small helper: creates an element with some text inside it.
// We use textContent (not innerHTML) on purpose: whatever the user typed is
// shown as plain text, so typing something like <script> can't run code.
function makeElement(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

// Builds the stats block for one player and returns it.
// Decides if "mine" beats "theirs" for one stat.
// higherIsBetter is true for average/floor/ceiling, false for swing
// (less swing = more consistent). We compare the ROUNDED numbers the user
// actually sees, so two values that both show "12.9" count as a tie and
// neither gets highlighted.
function isStatWinner(mine, theirs, higherIsBetter) {
  const a = Number(formatNumber(mine));
  const b = Number(formatNumber(theirs));
  return higherIsBetter ? a > b : a < b;
}

// Makes one row of a stat card, like "Floor (worst week): 11.8 pts".
// If this player wins the stat, the row gets the "stat-winner" class,
// which style.css colors light green.
function makeStatRow(label, value, isWinner) {
  const row = makeElement("li", label + ": " + value);
  if (isWinner) {
    row.classList.add("stat-winner");
  }
  return row;
}

// ---------------------------------------------------------------------------
// Ticket 7: floor-to-ceiling range bar
// Both bars use the SAME scale (lowest floor to highest ceiling of the two
// players), so a longer bar really means a wider range of outcomes.
// ---------------------------------------------------------------------------

// Turns a score into a position from 0% (left end) to 100% (right end).
// If min and max are equal (e.g. both players scored 10, 10, 10), there is
// no range to spread over, and dividing by (max - min) would divide by zero,
// so we just put everything in the middle.
function percentOnScale(value, min, max) {
  if (max === min) {
    return 50;
  }
  return ((value - min) / (max - min)) * 100;
}

// Builds the range bar for one player.
// sharedMin and sharedMax are the same for both cards.
function buildRangeBar(stats, sharedMin, sharedMax) {
  const floorPct = percentOnScale(stats.floor, sharedMin, sharedMax);
  const ceilingPct = percentOnScale(stats.ceiling, sharedMin, sharedMax);
  const averagePct = percentOnScale(stats.average, sharedMin, sharedMax);

  const wrapper = document.createElement("div");
  wrapper.classList.add("range");

  // The gray track is the full shared scale.
  const track = document.createElement("div");
  track.classList.add("range-track");
  // Screen readers can't "see" a bar, so describe it in words.
  track.setAttribute("role", "img");
  track.setAttribute("aria-label",
    "Range from " + round2(stats.floor) + " to " + round2(stats.ceiling) +
    " points, average " + round2(stats.average));

  // The colored fill starts at the floor and is as wide as floor-to-ceiling.
  const fill = document.createElement("div");
  fill.classList.add("range-fill");
  fill.style.left = floorPct + "%";
  fill.style.width = (ceilingPct - floorPct) + "%";

  // The dot sits at the average.
  const marker = document.createElement("div");
  marker.classList.add("range-avg");
  marker.style.left = averagePct + "%";

  track.appendChild(fill);
  track.appendChild(marker);
  wrapper.appendChild(track);

  // Labels under the track.
  const labels = document.createElement("div");
  labels.classList.add("range-labels");
  labels.appendChild(makeElement("span", "Floor " + round2(stats.floor)));
  labels.appendChild(makeElement("span", "Avg " + round2(stats.average)));
  labels.appendChild(makeElement("span", "Ceiling " + round2(stats.ceiling)));
  wrapper.appendChild(labels);

  return wrapper;
}

// Builds the stat card for one player. "other" is the opponent's stats,
// needed only to decide which rows to highlight.
function buildPlayerResult(player, stats, other) {
  const section = document.createElement("section");
  section.classList.add("card");
  section.appendChild(makeElement("h3", player.name));

  if (player.note !== "") {
    section.appendChild(makeElement("p", "Matchup note: " + player.note));
  }

  // Shared scale across BOTH players, so the two bars line up.
  const sharedMin = Math.min(stats.floor, other.floor);
  const sharedMax = Math.max(stats.ceiling, other.ceiling);
  section.appendChild(buildRangeBar(stats, sharedMin, sharedMax));

  const list = document.createElement("ul");
  list.appendChild(makeStatRow("Weeks counted", stats.count, false));
  list.appendChild(makeStatRow("Average", formatNumber(stats.average) + " pts",
    isStatWinner(stats.average, other.average, true)));
  list.appendChild(makeStatRow("Floor (worst week)", formatNumber(stats.floor) + " pts",
    isStatWinner(stats.floor, other.floor, true)));
  list.appendChild(makeStatRow("Ceiling (best week)", formatNumber(stats.ceiling) + " pts",
    isStatWinner(stats.ceiling, other.ceiling, true)));
  list.appendChild(makeStatRow("Standard deviation (how much scores swing)", formatNumber(stats.stdDev) + " pts",
    isStatWinner(stats.stdDev, other.stdDev, false)));
  section.appendChild(list);

  return section;
}

// Shows an error message and wipes old results so they can't be mistaken
// for the answer to the new input.
function showError(message) {
  document.getElementById("error-message").textContent = message;
  clearResults();
}

// Runs when "Compare Players" is clicked.
function comparePlayers() {
  const playerA = readPlayerInput("A");
  const playerB = readPlayerInput("B");
  const goal = readGoal();

  // Reuse the Ticket 1 engine. It never crashes; it returns ok or an error.
  const resultA = calculateStats(playerA.scores);
  const resultB = calculateStats(playerB.scores);

  // Stop at the first problem and say exactly which player it was.
  if (!resultA.ok) {
    showError(playerA.name + ": " + resultA.error);
    return;
  }
  if (!resultB.ok) {
    showError(playerB.name + ": " + resultB.error);
    return;
  }

  // Both are valid: clear any old error and draw the results.
  document.getElementById("error-message").textContent = "";

  clearResults(); // remove the previous comparison first

  // The verdict goes first so the answer is the first thing you see.
  const goalValue = readGoalValue();
  const verdictText = generateVerdict(playerA, playerB, resultA.stats, resultB.stats, goalValue);
  const verdict = document.getElementById("verdict");
  verdict.appendChild(makeElement("h2", "Analyst Verdict"));
  verdict.appendChild(makeElement("p", verdictText));

  // V2.0: remember this comparison so the AI button can explain it later,
  // then show the button.
  lastPayload = buildAIPayload(playerA, playerB, resultA.stats, resultB.stats, goalValue, verdictText);
  document.getElementById("ai-btn").hidden = false;

  // Then the numbers behind it, so the user can check the verdict.
  const stats = document.getElementById("player-stats");
  stats.appendChild(makeElement("h2", "Stats"));
  stats.appendChild(makeElement("p", "Your goal: " + goal));

  // The two cards go in one wrapper so CSS can place them side by side.
  const cards = document.createElement("div");
  cards.classList.add("card-row");
  cards.appendChild(buildPlayerResult(playerA, resultA.stats, resultB.stats));
  cards.appendChild(buildPlayerResult(playerB, resultB.stats, resultA.stats));
  stats.appendChild(cards);
}

// Copies one example player into that player's input boxes.
function fillPlayer(letter, example) {
  document.getElementById("name-" + letter).value = example.name;
  document.getElementById("scores-" + letter).value = example.scores;
  document.getElementById("note-" + letter).value = example.note;
}

// Runs when "Try Example" is clicked: fill both players, then compare
// right away so a new visitor sees results in one click.
function tryExample() {
  fillPlayer("A", EXAMPLE_PLAYERS.A);
  fillPlayer("B", EXAMPLE_PLAYERS.B);
  comparePlayers();
}

// Runs when "Clear" is clicked: empties all six player boxes, the results
// and any error, so you can type a new comparison without deleting by hand.
// The goal choice is left alone on purpose: your situation this week
// usually stays the same while you try different players.
function clearAll() {
  for (const letter of ["A", "B"]) {
    document.getElementById("name-" + letter).value = "";
    document.getElementById("scores-" + letter).value = "";
    document.getElementById("note-" + letter).value = "";
  }
  document.getElementById("error-message").textContent = "";
  clearResults();

  // Put the typing cursor back in the first box, ready for new input.
  document.getElementById("name-A").focus();
}

// Ticket 8: adds a quick tag (like "Questionable") to one player's note.
// Keeps whatever the user already typed, adds ", " between items, and
// skips the tag if it's already in the note.
function addTagToNote(letter, tag) {
  const input = document.getElementById("note-" + letter);
  const current = input.value.trim();

  // Split the note into its comma-separated parts and compare in lowercase,
  // so "questionable" and "Questionable" count as the same tag.
  const parts = current.split(",").map((part) => part.trim().toLowerCase());
  if (parts.includes(tag.toLowerCase())) {
    return; // already there, nothing to do
  }

  const updated = current === "" ? tag : current + ", " + tag;

  // Respect the box's maxlength (120). Setting .value from code skips that
  // limit, so we check it ourselves instead of making the note too long.
  if (updated.length > input.maxLength) {
    return;
  }
  input.value = updated;
}

// Connect every tag button to addTagToNote. Each button knows its player
// from data-player ("A" or "B") and its tag from its own text.
for (const button of document.querySelectorAll(".tag")) {
  button.addEventListener("click", () => {
    addTagToNote(button.dataset.player, button.textContent.trim());
  });
}

// ---------------------------------------------------------------------------
// V2.0 (Ticket 9): AI Analyst button, using a MOCK answer for now.
// The AI only ever gets numbers our code already calculated, so it can
// explain them but never has to invent stats. Ticket 10 swaps the mock for
// a real AI call through a serverless function, so no API key is ever in
// this public file.
// ---------------------------------------------------------------------------

// The latest successful comparison, packaged for the AI. null = nothing yet.
let lastPayload = null;

// Goes up by 1 every time results are cleared. If an AI answer comes back
// after the user already started a new comparison, its number won't match,
// so we throw that old answer away instead of showing it under new results.
let aiRequestId = 0;

// Packages everything the AI needs into one plain object, which becomes
// JSON when we send it in Ticket 10. Only facts we calculated or the user
// typed. Nothing made up.
function buildAIPayload(playerA, playerB, statsA, statsB, goal, baselineVerdict) {
  return {
    goal: goal, // "floor" or "ceiling"
    baselineVerdict: baselineVerdict,
    // Which player the rule-based verdict picked, or null if it picked
    // neither (too close to call, or both out). We find it by checking
    // which name follows "Start " in the verdict sentence.
    recommendedPlayer: [playerA, playerB]
      .map((player) => player.name)
      .find((name) => baselineVerdict.includes("Start " + name + ".")) || null,
    players: [playerA, playerB].map((player, i) => {
      const stats = i === 0 ? statsA : statsB;
      return {
        name: player.name,
        note: player.note,
        injuryStatus: detectInjuryStatus(player.note),
        stats: {
          count: stats.count,
          average: stats.average,
          floor: stats.floor,
          ceiling: stats.ceiling,
          stdDev: stats.stdDev,
          cv: stats.cv,
        },
      };
    }),
  };
}

// TEMPORARY stand-in for a real AI. It waits 600ms (like a network call)
// and then returns 3 sentences built only from the payload's numbers.
// "async" means it returns a Promise: the answer arrives later, and the
// code that calls it uses "await" to wait for it without freezing the page.
async function fetchAIBreakdown(payload) {
  // A Promise that finishes after 600ms: a fake "network delay".
  await new Promise((resolve) => setTimeout(resolve, 600));

  const [a, b] = payload.players;
  const goalText = payload.goal === "floor" ? "a safe floor" : "a boom ceiling";

  // Sentence 1: the plain facts for both players.
  const facts =
    a.name + " has averaged " + round2(a.stats.average) + " points (range " +
    round2(a.stats.floor) + " to " + round2(a.stats.ceiling) + "), while " +
    b.name + " has averaged " + round2(b.stats.average) + " (range " +
    round2(b.stats.floor) + " to " + round2(b.stats.ceiling) + ").";

  // Sentence 2: focus on the number that matters for the user's goal.
  let focus;
  if (payload.goal === "floor") {
    const safer = a.stats.floor >= b.stats.floor ? a : b;
    const other = safer === a ? b : a;
    focus = safer.name + " has the safer floor: their worst week was " +
      round2(safer.stats.floor) + " vs. " + round2(other.stats.floor) +
      ", and they swing about " + round2(safer.stats.stdDev) + " points a week.";
  } else {
    const boomier = a.stats.ceiling >= b.stats.ceiling ? a : b;
    const other = boomier === a ? b : a;
    focus = boomier.name + " has the bigger upside: their best week was " +
      round2(boomier.stats.ceiling) + " vs. " + round2(other.stats.ceiling) +
      ", even though they swing about " + round2(boomier.stats.stdDev) + " points a week.";
  }

  // Sentence 3: tie back to the rule-based pick. Injuries come first,
  // because a player who isn't playing scores 0.
  const outPlayer = payload.players.find((p) => p.injuryStatus === "out");
  let closing;
  if (payload.recommendedPlayer === null) {
    closing = "The verdict above doesn't pick either player, so trust the matchup or look elsewhere.";
  } else if (outPlayer) {
    closing = "But your note marks " + outPlayer.name + " as out, so availability beats the numbers and the verdict picks " +
      payload.recommendedPlayer + ".";
  } else {
    closing = "That's why the verdict above picks " + payload.recommendedPlayer + " for " + goalText + ".";
  }

  return facts + " " + focus + " " + closing;
}

// Empties the AI box and resets the button.
function clearAI() {
  aiRequestId++; // any answer still on its way is now out of date
  document.getElementById("ai-verdict").replaceChildren();
  const button = document.getElementById("ai-btn");
  button.disabled = false;
  button.hidden = true;
}

// Runs when "Get AI Breakdown" is clicked.
async function getAIBreakdown() {
  if (lastPayload === null) {
    return; // nothing to explain yet
  }

  const button = document.getElementById("ai-btn");
  const box = document.getElementById("ai-verdict");
  const myId = aiRequestId;

  // Loading state: block double-clicks and show we're working.
  button.disabled = true;
  box.replaceChildren(makeElement("p", "Thinking..."));

  try {
    const answer = await fetchAIBreakdown(lastPayload);
    if (myId !== aiRequestId) {
      return; // results changed while we waited; drop this old answer
    }
    box.replaceChildren(
      makeElement("h2", "AI Breakdown (demo)"),
      makeElement("p", answer)
    );
  } catch (error) {
    if (myId !== aiRequestId) {
      return;
    }
    // Something went wrong. The rule-based verdict is still right there.
    box.replaceChildren(
      makeElement("p", "Sorry, the AI breakdown isn't available right now. " +
        "The rule-based verdict above is still valid.")
    );
  } finally {
    // "finally" runs whether it worked or failed, so the button always comes back.
    if (myId === aiRequestId) {
      button.disabled = false;
    }
  }
}

// Connect the buttons to the functions above.
// addEventListener means "when this button is clicked, run this function".
document.getElementById("compare-button").addEventListener("click", comparePlayers);
document.getElementById("example-button").addEventListener("click", tryExample);
document.getElementById("clear-button").addEventListener("click", clearAll);
document.getElementById("ai-btn").addEventListener("click", getAIBreakdown);
