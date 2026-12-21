// app.js — Fantasy GM Assistant
// Ticket 1: score parser + deterministic stats engine.
// Every number shown to the user is calculated here in plain JavaScript,
// so the app can never "make up" a stat.

// The smallest number of valid weeks we need. With only 1 score there is
// no "spread" to measure, so floor/ceiling/consistency would be meaningless.
const MIN_WEEKS = 2;

// Turns messy text like "10, abc, , 20, 15" into a clean array [10, 20, 15].
// We split on commas, trim the spaces, and keep only pieces that are real
// numbers. Junk like "abc" or empty slots is quietly skipped so the app
// never crashes on a typo.
function parseScores(text) {
  // If someone passes nothing (or not text), treat it as "no scores".
  if (typeof text !== "string") {
    return [];
  }

  const pieces = text.split(",");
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
// Console tests
// Open index.html in Chrome, press F12, and look at the Console tab.
// Every line should say PASS. You can also call calculateStats("...")
// yourself in the Console to try your own inputs.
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

  console.log("--- " + passed + " of " + total + " tests passed ---");
  return passed === total;
}

runTests();
