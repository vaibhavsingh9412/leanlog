// Turns a spoken or typed sentence into structured log entries.
// "weight 81.5, walked 9k steps and had 2 rotis with dal and chicken curry for lunch"
//  -> { weight: 81.5, steps: 9000, meal: "lunch", foods: [...], unknown: [] }

(function (root) {
  const NUMBER_WORDS = {
    a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, fifteen: 15, twenty: 20, half: 0.5, couple: 2, few: 3, dozen: 12, quarter: 0.25,
    ek: 1, paanch: 5, aadha: 0.5, adha: 0.5,
  };
  const MEALS = [
    ["late night", "late"], ["midnight", "late"], ["late-night", "late"],
    ["breakfast", "breakfast"], ["nashta", "breakfast"],
    ["lunch", "lunch"], ["dinner", "dinner"], ["supper", "dinner"],
    ["snack", "snack"], ["snacks", "snack"], ["evening snack", "snack"],
  ];
  const SIZE = { small: 0.75, chhota: 0.75, large: 1.5, big: 1.5, bada: 1.5, medium: 1, full: 1, extra: 1.5 };
  const UNIT_WORDS = new Set(["bowl", "bowls", "katori", "katoris", "cup", "cups", "glass", "glasses", "plate", "plates",
    "piece", "pieces", "pcs", "pc", "slice", "slices", "serving", "servings", "handful", "handfuls", "spoon", "spoons",
    "tsp", "teaspoon", "teaspoons", "tbsp", "tablespoon", "tablespoons", "scoop", "scoops", "packet", "packets", "pack",
    "can", "cans", "bottle", "bottles", "mug", "mugs", "peg", "pegs", "g", "gm", "gms", "gram", "grams", "ml", "kg"]);
  const STOP = new Set(["i", "had", "have", "ate", "eaten", "eat", "drank", "drink", "drunk", "for", "my", "the", "of", "with",
    "and", "some", "little", "bit", "today", "just", "also", "then", "plus", "at", "in", "on", "me", "morning", "evening",
    "night", "afternoon", "late", "about", "around", "like", "along", "side", "it", "was", "is", "were", "this", "that", "to",
    "too", "so", "um", "uh", "okay", "ok", "log", "add", "please", "aur", "ke", "ka", "ki", "saath", "khaya", "liya", "piya",
    "mein", "ne", "maine", "got", "having", "took", "taken", "plain", "homemade", "home", "made", "fresh", "hot", "cold",
    "more", "another", "walked", "did", "drank", "done", "went", "eating", "drinking", "again", "lot", "lots", "whole", "only", "or", "but", "after", "before", "post", "pre", "workout"]);

  const singular = (w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
  const tok = (s) => s.split(/\s+/).filter(Boolean).map(singular);

  function normalize(text) {
    let t = " " + String(text).toLowerCase() + " ";
    t = t.replace(/(\d),(\d{3})/g, "$1$2"); // 8,000 -> 8000
    t = t.replace(/(\d+(?:\.\d+)?)\s*and\s+a\s+half/g, (_, n) => String(parseFloat(n) + 0.5));
    t = t.replace(/\b(one|ek)\s+and\s+a\s+half\b/g, "1.5").replace(/\bdedh\b/g, "1.5").replace(/\bdhai\b/g, "2.5");
    t = t.replace(/(\d)([a-z])/g, "$1 $2"); // 200g -> 200 g, 8k -> 8 k
    t = t.replace(/[^a-z0-9.\s-]/g, " ").replace(/\s-\s|\s-|-\s/g, " ");
    t = t.replace(/\.(\s|$)/g, " ");
    return t.replace(/\s+/g, " ").trim();
  }

  function num(word) {
    if (word == null) return null;
    if (/^\d+(\.\d+)?$/.test(word)) return parseFloat(word);
    return Object.prototype.hasOwnProperty.call(NUMBER_WORDS, word) ? NUMBER_WORDS[word] : null;
  }

  const N = "(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|a|an|half)";
  const toNum = (s) => num(s);

  // Pull out non-food facts first; each match is blanked so it isn't read as food.
  function extractFacts(t, out) {
    const take = (re, fn) => { t = t.replace(re, (...m) => { const r = fn(...m); return r === false ? m[0] : " "; }); };

    take(/\b(?:my\s+)?weigh(?:t|ed|ing)?\s*(?:is|was|at|of|in at|today)?\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kgs|kilo|kilos|kilograms)?/g,
      (_, w) => { const v = parseFloat(w); if (v < 30 || v > 250) return false; out.weight = v; });
    take(/\b(\d{2,3}(?:\.\d+)?)\s*(?:kg|kgs|kilo|kilos|kilograms)\b(?!\s*(?:of|chicken|paneer|rice))/g,
      (_, w) => { const v = parseFloat(w); if (v < 30 || v > 250) return false; out.weight = v; });

    take(/\b(\d+(?:\.\d+)?)\s*(k|thousand)?\s*steps?\b/g, (_, n, k) => { out.steps = Math.round(parseFloat(n) * (k ? 1000 : 1)); });
    take(/\bsteps?\s*(?:count|today|is|was|were)?\s*(\d+(?:\.\d+)?)\s*(k|thousand)?\b/g, (_, n, k) => { out.steps = Math.round(parseFloat(n) * (k ? 1000 : 1)); });
    take(/\b(?:walked|walk|walking)\s*(\d+(?:\.\d+)?)\s*(?:km|kms|kilometers?|kilometres?)\b/g, (_, n) => { out.steps = Math.round(parseFloat(n) * 1300); out.stepsFromKm = parseFloat(n); });

    const waterUnit = (u, n) => (/^l|litre|liter/.test(u) ? n * 4 : /bottle/.test(u) ? n * 4 : /ml/.test(u) ? n / 250 : n);
    take(new RegExp("\\b" + N + "\\s*(glasses|glass|litres|litre|liters|liter|l|bottles|bottle|ml)\\s*(?:of\\s*)?(?:water|pani|paani)\\b", "g"),
      (_, n, u) => { out.water = (out.water || 0) + waterUnit(u, toNum(n)); });
    take(new RegExp("\\b(?:water|pani|paani)\\s*" + N + "\\s*(glasses|glass|litres|litre|liters|liter|l|bottles|bottle|ml)\\b", "g"),
      (_, n, u) => { out.water = (out.water || 0) + waterUnit(u, toNum(n)); });

    take(/\bslept\s*(?:for\s*)?(?:about\s*)?(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/g, (_, n) => { out.sleep = parseFloat(n); });
    take(/\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\s*(?:of\s*)?sleep\b/g, (_, n) => { out.sleep = parseFloat(n); });
    take(/\bsleep\s*(?:was|of)?\s*(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/g, (_, n) => { out.sleep = parseFloat(n); });

    const ACT = "(workout|exercise|gym|yoga|run|running|jog|jogging|cycling|cycle|walk|walking|swim|swimming|weights|strength training|pushups|push ups|badminton|cricket|football|hiit|cardio|stretching)";
    const RATE = { yoga: 3, stretching: 2.5, walk: 4, walking: 4, run: 10, running: 10, jog: 8, jogging: 8, cycling: 7, cycle: 7,
      swim: 8, swimming: 8, badminton: 6, cricket: 5, football: 8, hiit: 10, cardio: 8 };
    const addWorkout = (min, act) => {
      const a = act.replace("push ups", "pushups");
      out.workouts = out.workouts || [];
      out.workouts.push({ type: a, min, kcal: Math.round(min * (RATE[a] || 6)) });
    };
    take(new RegExp("\\b(\\d+)\\s*(?:min|mins|minutes|minute)\\s*(?:of\\s*)?" + ACT + "\\b", "g"), (_, m, a) => addWorkout(parseInt(m, 10), a));
    take(new RegExp("\\b(?:did\\s*(?:a|some)?\\s*)?" + ACT + "\\s*(?:for\\s*)?(\\d+)\\s*(?:min|mins|minutes|minute)\\b", "g"), (_, a, m) => addWorkout(parseInt(m, 10), a));
    take(/\b(?:an?|one|1)\s*hours?\s*(?:of\s*)?(workout|exercise|gym|yoga|walk|walking|running|cycling|badminton|cricket|football)\b/g, (_, a) => addWorkout(60, a));

    return t;
  }

  function detectMeal(t) {
    for (const [w, m] of MEALS) if (new RegExp("\\b" + w + "\\b").test(t)) return m;
    return null;
  }

  function mealForTime(d) {
    const h = d.getHours() + d.getMinutes() / 60;
    if (h >= 4 && h < 11) return "breakfast";
    if (h < 16 && h >= 11) return "lunch";
    if (h < 19 && h >= 16) return "snack";
    if (h < 23 && h >= 19) return "dinner";
    return "late";
  }

  function detectCommand(t) {
    if (/\b(undo|delete last|remove last|cancel last|scratch that)\b/.test(t)) return "undo";
    if (/\b(how am i doing|how much (?:is )?left|calories left|remaining|summary|status|how many calories|what can i eat|what should i eat)\b/.test(t)) return "status";
    return null;
  }

  function buildIndex(foods) {
    const entries = [];
    for (const f of foods) for (const a of f.aliases) entries.push({ words: tok(normalize(a)), food: f });
    entries.sort((x, y) => y.words.length - x.words.length);
    return entries;
  }

  function parseFoods(t, foods) {
    const index = buildIndex(foods);
    const words = tok(t);
    const used = new Array(words.length).fill(false);
    const items = [];
    let qty = null, unit = null, size = 1;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const n = num(w);
      if (n != null && !(w === "a" || w === "an") ) { qty = qty != null && n === 0.5 && qty >= 1 ? qty + 0.5 : n; used[i] = true; continue; }
      if (w === "a" || w === "an") { if (qty == null) qty = 1; used[i] = true; continue; }
      if (SIZE[w]) { size = SIZE[w]; used[i] = true; continue; }
      if (UNIT_WORDS.has(w) || UNIT_WORDS.has(w + "s")) { unit = w; used[i] = true; continue; }
      let hit = null;
      for (const e of index) {
        const L = e.words.length;
        if (i + L > words.length) continue;
        let ok = true;
        for (let k = 0; k < L; k++) if (words[i + k] !== e.words[k]) { ok = false; break; }
        if (ok) { hit = e; break; }
      }
      if (!hit) { if (!STOP.has(w)) { qty = null; unit = null; size = 1; } continue; }
      const f = hit.food;
      // "chai with sugar" already includes sugar
      const prev = items[items.length - 1];
      if (f.name === "Sugar" && prev && /chai|coffee/i.test(prev.name) && words[i - 1] === "with") {
        for (let k = 0; k < hit.words.length; k++) used[i + k] = true;
        i += hit.words.length - 1; continue;
      }
      let servings = qty == null ? 1 : qty;
      if (unit && f.g && /^(g|gm|gms|gram|grams|ml)$/.test(unit) && qty != null) servings = qty / f.g;
      else if (unit === "kg" && f.g && qty != null) servings = (qty * 1000) / f.g;
      else if (unit && /^plate/.test(unit) && f.tags.includes("bowl")) servings *= 2;
      else if (unit && /^(bowl|katori|cup)/.test(unit) && f.tags.includes("plate")) servings *= 0.6;
      else if (unit && /^(tbsp|tablespoon)/.test(unit) && f.unit === "1 tsp") servings *= 3;
      if (f.tags.includes("egg2") && qty != null && hit.words.includes("egg")) servings = qty / 2; // "3 egg omelette"
      servings = Math.round(servings * size * 100) / 100;
      items.push({ foodId: f.id, name: f.name, unit: f.unit, servings, kcal: Math.round(f.kcal * servings), p: Math.round(f.p * servings * 10) / 10 });
      for (let k = 0; k < hit.words.length; k++) used[i + k] = true;
      i += hit.words.length - 1;
      // "4 marie biscuits": a second alias of the same food right after the first is the same item
      for (const e of index) {
        if (e.food !== f) continue;
        const L = e.words.length;
        if (e.words.every((x, k) => words[i + 1 + k] === x)) { for (let k = 0; k < L; k++) used[i + 1 + k] = true; i += L; break; }
      }
      qty = null; unit = null; size = 1;
    }
    // Group leftover meaningful words into phrases the user may want to add as custom foods.
    const unknown = [];
    let cur = [];
    const mealWords = new Set(MEALS.map(([w]) => w).join(" ").split(" ").map(singular));
    for (let i = 0; i <= words.length; i++) {
      const w = words[i];
      const junk = i === words.length || used[i] || STOP.has(w) || mealWords.has(w) || w.length < 2;
      if (junk) { if (cur.length) unknown.push(cur.join(" ")); cur = []; } else cur.push(w);
    }
    return { items, unknown };
  }

  function parse(text, foods, now) {
    const out = { raw: text, foods: [], unknown: [] };
    let t = normalize(text);
    out.command = detectCommand(t);
    if (out.command) return out;
    out.meal = detectMeal(t);
    t = extractFacts(t, out);
    const { items, unknown } = parseFoods(t, foods);
    out.foods = items;
    out.unknown = unknown;
    out.mealGuess = out.meal || mealForTime(now || new Date());
    return out;
  }

  const api = { parse, normalize, mealForTime };
  if (typeof module !== "undefined") module.exports = api;
  else root.Parser = api;
})(typeof window !== "undefined" ? window : globalThis);
