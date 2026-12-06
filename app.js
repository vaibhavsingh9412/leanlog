/* LeanLog: voice-first diet tracker. All data stays on the phone (localStorage). */
(() => {
  "use strict";
  const KEY = "leanlog.v1";
  const MEALS = [["breakfast", "Breakfast"], ["lunch", "Lunch"], ["snack", "Snacks"], ["dinner", "Dinner"], ["late", "Late night"]];
  const MEAL_NAME = Object.fromEntries(MEALS);
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Math.round(n).toLocaleString("en-IN");
  const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString("en-IN");
  const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const dateOf = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = dateOf(k); d.setDate(d.getDate() + n); return keyOf(d); };
  const todayKey = () => keyOf(new Date());
  const shortDate = (k) => dateOf(k).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---------- State ----------
  const DEFAULT = {
    profile: { sex: "male", age: 30, heightCm: 175, startWeight: 75, goalWeight: 69, activity: 1.3, ratePerWeek: 0.5 },
    needsSetup: true,
    overrides: { kcal: null, protein: null, steps: 10000, water: 10 },
    settings: { speak: true, autoSave: true, lang: "en-IN" },
    customFoods: [],
    days: {},
    createdAt: todayKey(),
  };
  let state = load();
  let viewDay = todayKey();
  let tab = "today";

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.days) return { ...DEFAULT, needsSetup: false, ...s, profile: { ...DEFAULT.profile, ...s.profile }, overrides: { ...DEFAULT.overrides, ...s.overrides }, settings: { ...DEFAULT.settings, ...s.settings } };
    } catch (e) { /* fall through */ }
    const fresh = JSON.parse(JSON.stringify(DEFAULT));
    return fresh;
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
  function day(k = viewDay) { return (state.days[k] = state.days[k] || { foods: [] }); }
  const allFoods = () => FOODS.concat(state.customFoods);

  // ---------- Targets ----------
  function latestWeight() {
    const ks = Object.keys(state.days).filter((k) => state.days[k].weight).sort();
    return ks.length ? state.days[ks[ks.length - 1]].weight : state.profile.startWeight;
  }
  function targets() {
    const p = state.profile, w = latestWeight();
    const bmr = 10 * w + 6.25 * p.heightCm - 5 * p.age + (p.sex === "male" ? 5 : -161);
    const tdee = bmr * p.activity;
    const deficit = (p.ratePerWeek * 7700) / 7;
    const floor = p.sex === "male" ? 1500 : 1200;
    const kcal = Math.max(floor, Math.round((tdee - deficit) / 50) * 50);
    const protein = Math.round((1.6 * Math.min(w, p.goalWeight + 4)) / 5) * 5;
    const o = state.overrides;
    return { bmr, tdee, kcal: o.kcal || kcal, autoKcal: kcal, protein: o.protein || protein, autoProtein: protein, steps: o.steps || 10000, water: o.water || 10 };
  }
  function totals(k = viewDay) {
    const d = state.days[k] || { foods: [] };
    return d.foods.reduce((a, f) => ({ kcal: a.kcal + f.kcal, p: a.p + f.p }), { kcal: 0, p: 0 });
  }

  // ---------- Voice ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, listening = false, finalText = "", heardText = "", silenceTimer = null, gotResult = false;
  function speak(text) {
    if (!state.settings.speak || !window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = state.settings.lang;
    const v = speechSynthesis.getVoices().find((x) => x.lang === state.settings.lang) || speechSynthesis.getVoices().find((x) => x.lang.startsWith("en"));
    if (v) u.voice = v;
    u.rate = 1.05;
    speechSynthesis.speak(u);
  }
  function startListening() {
    if (!SR) {
      showLive("Voice isn't supported in this browser. Tap the text box and use your keyboard's mic to dictate.", false);
      $("#textInput").focus();
      return;
    }
    if (window.speechSynthesis) speechSynthesis.cancel();
    rec = new SR();
    rec.lang = state.settings.lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    finalText = ""; heardText = ""; gotResult = false;
    // iPhone Safari often never marks results final, so rebuild the full transcript
    // from every result each time and use it when listening ends.
    rec.onresult = (e) => {
      gotResult = true;
      let fin = "", all = "";
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        all += t + " ";
        if (e.results[i].isFinal) fin += t + " ";
      }
      finalText = fin; heardText = all.trim();
      showLive(heardText || "Listening…", !fin);
      // Some browsers keep listening after you stop talking: end it after 1.8 s of silence.
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => { try { rec.stop(); } catch (_) {} }, 1800);
    };
    rec.onerror = (e) => {
      const msg = e.error === "service-not-allowed"
        ? "Voice isn't available in this mode on your phone. Tap the text box and use your keyboard's mic instead."
        : e.error === "not-allowed"
        ? "Microphone blocked. Allow mic access for this site in your browser settings, or type instead."
        : e.error === "no-speech" ? "Didn't hear anything. Tap the mic and try again." : "Voice error: " + e.error;
      voiceFailed = true;
      showLive(msg, false);
    };
    let voiceFailed = false;
    rec.onend = () => {
      clearTimeout(silenceTimer);
      setListening(false);
      const t = (finalText.trim() || heardText).trim();
      if (t) { hideLive(); handleInput(t, true); }
      else if (!voiceFailed) showLive(gotResult ? "Didn't catch that. Tap the mic and try again." : "Didn't hear anything. Tap the mic and try again, or type below.", false);
    };
    try { rec.start(); setListening(true); showLive("Listening… say what you ate, your weight or steps", true); }
    catch (e) { showLive("Couldn't start the mic: " + e.message, false); }
  }
  function setListening(on) {
    listening = on;
    $("#mic").classList.toggle("listening", on);
    $("#mic").setAttribute("aria-label", on ? "Stop listening" : "Start voice log");
  }
  function showLive(text, interim) { const el = $("#live"); el.hidden = false; el.textContent = text; el.classList.toggle("interim", !!interim); }
  function hideLive() { $("#live").hidden = true; }

  // ---------- Input handling ----------
  function handleInput(text, fromVoice) {
    const isToday = viewDay === todayKey();
    const r = Parser.parse(text, allFoods(), isToday ? new Date() : new Date(dateOf(viewDay).setHours(13)));
    if (r.command === "undo") return undoLast();
    if (r.command === "status") return sayStatus();

    const facts = [];
    const d = day();
    if (r.weight) { d.weight = r.weight; facts.push(`weight ${fmt1(r.weight)} kg`); }
    if (r.steps) { d.steps = r.steps; facts.push(`${fmt(r.steps)} steps`); }
    if (r.water) { d.water = Math.round(((d.water || 0) + r.water) * 10) / 10; facts.push(`${fmt1(r.water)} glasses of water`); }
    if (r.sleep) { d.sleep = r.sleep; facts.push(`${fmt1(r.sleep)} hours sleep`); }
    if (r.workouts) { d.workouts = (d.workouts || []).concat(r.workouts); r.workouts.forEach((w) => facts.push(`${w.min} min ${w.type}`)); }
    if (facts.length) save();

    if (!r.foods.length && !r.unknown.length) {
      if (facts.length) { render(); confirmSpeak("Logged " + facts.join(", ") + "."); }
      else { toast("Didn't catch any food or numbers in that. Try “2 roti and dal for lunch”."); speak("Sorry, I didn't catch that."); }
      return;
    }
    const pending = { text, meal: r.mealGuess, items: r.foods.map((f) => ({ ...f })), unknown: r.unknown, facts };
    if (fromVoice && state.settings.autoSave && !r.unknown.length) commitPending(pending, true);
    else openConfirm(pending);
  }

  function commitPending(p, withUndo) {
    const d = day();
    const t = Date.now();
    const added = p.items.map((it) => ({ id: uid(), t, meal: p.meal, foodId: it.foodId, name: it.name, unit: it.unit, servings: it.servings, kcal: it.kcal, p: it.p }));
    d.foods.push(...added);
    save();
    render();
    const kcal = added.reduce((a, x) => a + x.kcal, 0);
    const left = targets().kcal - totals().kcal;
    const names = added.map((x) => (x.servings !== 1 ? fmt1(x.servings) + " " : "") + x.name.replace(/\s*\(.*\)/, "")).join(", ");
    const facts = p.facts.length ? ` Also logged ${p.facts.join(", ")}.` : "";
    const msg = `${names}: ${fmt(kcal)} calories.${facts} ${left >= 0 ? fmt(left) + " left today." : fmt(-left) + " over today."}`;
    confirmSpeak(msg, withUndo ? () => { d.foods = d.foods.filter((f) => !added.includes(f)); save(); render(); toast("Removed."); } : null);
  }
  function confirmSpeak(msg, undo) { toast(msg, undo); speak(msg); }

  function undoLast() {
    const d = day();
    if (!d.foods.length) { speak("Nothing to undo."); return toast("Nothing to undo."); }
    const lastT = Math.max(...d.foods.map((f) => f.t));
    const removed = d.foods.filter((f) => f.t === lastT);
    d.foods = d.foods.filter((f) => f.t !== lastT);
    save(); render();
    const msg = "Removed " + removed.map((f) => f.name.replace(/\s*\(.*\)/, "")).join(", ") + ".";
    toast(msg); speak(msg);
  }

  function sayStatus() {
    const T = targets(), s = totals(), d = day();
    const left = T.kcal - s.kcal, pLeft = T.protein - s.p;
    let msg = `You've had ${fmt(s.kcal)} calories and ${fmt(s.p)} grams of protein. `;
    msg += left >= 0 ? `${fmt(left)} calories left` : `${fmt(-left)} calories over`;
    msg += pLeft > 0 ? `, and ${fmt(pLeft)} grams of protein to go.` : ", and you've hit your protein.";
    if (d.steps) msg += ` Steps: ${fmt(d.steps)} of ${fmt(T.steps)}.`;
    const sug = suggestions(left, pLeft);
    if (sug.length && left > 150) msg += ` Something like ${sug[0].name.replace(/\s*\(.*\)/, "")} would fit.`;
    toast(msg); speak(msg);
  }

  function suggestions(kLeft, pLeft) {
    if (kLeft < 120) return [];
    return allFoods()
      .filter((f) => f.tags && f.tags.includes("hp") && f.kcal <= kLeft && f.kcal >= 60)
      .sort((a, b) => (pLeft > 10 ? b.p / b.kcal - a.p / a.kcal : b.kcal - a.kcal))
      .slice(0, 4);
  }

  // ---------- Confirm sheet ----------
  function openConfirm(p) {
    const draw = () => {
      const kc = p.items.reduce((a, x) => a + x.kcal, 0), pr = p.items.reduce((a, x) => a + x.p, 0);
      sheet(`
        <h3>Check and save</h3>
        ${p.text ? `<p class="quote">“${esc(p.text)}”</p>` : ""}
        <div class="seg" role="group" aria-label="Meal">${MEALS.map(([k, n]) => `<button data-meal="${k}" aria-pressed="${p.meal === k}">${n}</button>`).join("")}</div>
        ${p.items.map((it, i) => `
          <div class="row">
            <div class="name">${esc(it.name)}<small>${esc(it.unit)} · ${fmt(it.kcal)} kcal · ${fmt1(it.p)} g protein</small></div>
            <div class="stepper"><button data-dec="${i}" aria-label="Less">−</button><span>${fmt1(it.servings)}</span><button data-inc="${i}" aria-label="More">+</button></div>
            <button class="x" data-rm="${i}" aria-label="Remove ${esc(it.name)}">×</button>
          </div>`).join("")}
        ${p.items.length ? `<div class="totals"><span>Total</span><span class="num">${fmt(kc)} kcal · ${fmt1(pr)} g protein</span></div>` : ""}
        ${p.unknown.map((u, i) => `<div class="unknown"><span>Didn't recognise “${esc(u)}”</span><button class="btn small-btn" data-addfood="${i}">Add it</button><button class="x" data-skip="${i}" aria-label="Ignore">×</button></div>`).join("")}
        ${p.facts.length ? `<p class="muted small">Already saved: ${esc(p.facts.join(", "))}</p>` : ""}
        <div class="actions"><button class="btn" data-cancel>Cancel</button><button class="btn primary" data-save ${p.items.length ? "" : "disabled"}>Save</button></div>`);
    };
    const rescale = (it, s) => {
      const f = allFoods().find((x) => x.id === it.foodId);
      it.servings = Math.max(0.25, Math.round(s * 4) / 4);
      it.kcal = Math.round(f.kcal * it.servings);
      it.p = Math.round(f.p * it.servings * 10) / 10;
    };
    draw();
    $("#sheet").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.meal) p.meal = b.dataset.meal;
      else if (b.dataset.inc) { const it = p.items[+b.dataset.inc]; rescale(it, it.servings + (it.servings < 1 ? 0.25 : 0.5)); }
      else if (b.dataset.dec) { const it = p.items[+b.dataset.dec]; rescale(it, it.servings - (it.servings <= 1 ? 0.25 : 0.5)); }
      else if (b.dataset.rm) p.items.splice(+b.dataset.rm, 1);
      else if (b.dataset.skip) p.unknown.splice(+b.dataset.skip, 1);
      else if (b.dataset.addfood) {
        const name = p.unknown[+b.dataset.addfood];
        return openCustomFood(name, (food) => {
          p.unknown.splice(+b.dataset.addfood, 1);
          p.items.push({ foodId: food.id, name: food.name, unit: food.unit, servings: 1, kcal: food.kcal, p: food.p });
          openConfirm(p);
        }, () => openConfirm(p));
      }
      else if ("cancel" in b.dataset) return closeSheet();
      else if ("save" in b.dataset) { closeSheet(); return commitPending(p, false); }
      draw();
    };
  }

  function openCustomFood(name, onSaved, onCancel) {
    sheet(`
      <h3>Add a food</h3>
      <p class="muted small">Saved on your phone. Next time just say its name. Check the label or search “${esc(name || "food")} calories” for values.</p>
      <form class="stack" id="cf">
        <input name="name" placeholder="Name, e.g. Quinoa salad" value="${esc(name ? name[0].toUpperCase() + name.slice(1) : "")}" required>
        <input name="unit" placeholder="Serving, e.g. 1 bowl" value="1 serving" required>
        <div class="grid2"><input name="kcal" type="number" inputmode="decimal" placeholder="Calories" required min="0"><input name="p" type="number" inputmode="decimal" placeholder="Protein (g)" min="0" step="0.1"></div>
        <input name="aliases" placeholder="Other names you say (comma separated)">
        <div class="actions"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary">Save food</button></div>
      </form>`);
    $("#sheet").onclick = (e) => { if (e.target.closest("[data-cancel]")) (onCancel || closeSheet)(); };
    $("#cf").onsubmit = (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const aliases = [f.name, ...String(f.aliases || "").split(",")].map((s) => s.trim().toLowerCase()).filter(Boolean);
      const food = { id: "c" + uid(), name: f.name.trim(), aliases, kcal: +f.kcal, p: +(f.p || 0), unit: f.unit.trim(), g: 0, tags: +(f.p || 0) / Math.max(+f.kcal, 1) >= 0.08 ? ["hp"] : [] };
      state.customFoods.push(food); save();
      onSaved ? onSaved(food) : closeSheet();
      toast(`Added ${food.name}.`);
    };
  }

  function openEntry(entry) {
    const f = allFoods().find((x) => x.id === entry.foodId);
    const draw = () => sheet(`
      <h3>${esc(entry.name)}</h3>
      <p class="muted small">${esc(entry.unit)} per serving</p>
      <div class="row"><div class="name">Servings<small>${fmt(entry.kcal)} kcal · ${fmt1(entry.p)} g protein</small></div>
        <div class="stepper"><button data-dec aria-label="Less">−</button><span>${fmt1(entry.servings)}</span><button data-inc aria-label="More">+</button></div></div>
      <div class="seg" role="group" aria-label="Meal">${MEALS.map(([k, n]) => `<button data-meal="${k}" aria-pressed="${entry.meal === k}">${n}</button>`).join("")}</div>
      <div class="actions"><button class="btn danger" data-del>Delete</button><button class="btn primary" data-done>Done</button></div>`);
    const rescale = (s) => {
      entry.servings = Math.max(0.25, Math.round(s * 4) / 4);
      if (f) { entry.kcal = Math.round(f.kcal * entry.servings); entry.p = Math.round(f.p * entry.servings * 10) / 10; }
    };
    draw();
    $("#sheet").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if ("inc" in b.dataset) rescale(entry.servings + (entry.servings < 1 ? 0.25 : 0.5));
      else if ("dec" in b.dataset) rescale(entry.servings - (entry.servings <= 1 ? 0.25 : 0.5));
      else if (b.dataset.meal) entry.meal = b.dataset.meal;
      else if ("del" in b.dataset) { const d = day(); d.foods = d.foods.filter((x) => x !== entry); save(); closeSheet(); render(); return; }
      else if ("done" in b.dataset) { save(); closeSheet(); render(); return; }
      draw();
    };
  }

  function openFact(kind) {
    const d = day();
    const meta = {
      weight: ["Weight", "kg", d.weight, "0.1"], steps: ["Steps", "steps", d.steps, "100"],
      water: ["Water", "glasses (250 ml)", d.water, "1"], sleep: ["Sleep", "hours", d.sleep, "0.5"],
    }[kind];
    sheet(`
      <h3>${meta[0]}</h3>
      <form class="stack" id="ff">
        <input name="v" type="number" inputmode="decimal" step="${meta[3]}" min="0" value="${meta[2] ?? ""}" placeholder="${meta[1]}" aria-label="${meta[0]} in ${meta[1]}">
        <p class="muted small">Tip: you can just say “${{ weight: "weight 81.4", steps: "8,500 steps", water: "2 glasses of water", sleep: "slept 7 hours" }[kind]}”.</p>
        <div class="actions"><button type="button" class="btn" data-clear>Clear</button><button class="btn primary">Save</button></div>
      </form>`);
    const input = $("#ff input"); setTimeout(() => input.focus(), 50);
    $("#sheet").onclick = (e) => { if (e.target.closest("[data-clear]")) { delete d[kind]; save(); closeSheet(); render(); } };
    $("#ff").onsubmit = (e) => { e.preventDefault(); const v = parseFloat(input.value); if (v >= 0) d[kind] = v; else delete d[kind]; save(); closeSheet(); render(); };
  }

  function sheet(html) {
    $("#sheet").innerHTML = html; $("#sheet").hidden = false; $("#backdrop").hidden = false;
    $("#sheet").onclick = null;
  }
  function closeSheet() { $("#sheet").hidden = true; $("#backdrop").hidden = true; $("#sheet").innerHTML = ""; }

  let toastTimer;
  function toast(msg, undo) {
    const el = $("#toast");
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ""}`;
    el.hidden = false;
    if (undo) el.querySelector("button").onclick = () => { undo(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), undo ? 7000 : 5000);
  }

  // ---------- Views ----------
  function render() {
    document.body.className = "tab-" + tab;
    document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    const isToday = viewDay === todayKey();
    $("#dateLabel").textContent = isToday ? "Today" : viewDay === addDays(todayKey(), -1) ? "Yesterday" : dateOf(viewDay).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    $("#nextDay").disabled = isToday;
    $(".top").style.display = tab === "today" ? "" : "none";
    $("#view").innerHTML = tab === "today" ? viewToday() : tab === "progress" ? viewProgress() : viewSettings();
    if (tab === "progress") bindCharts();
    if (tab === "settings") bindSettings();
  }

  const TIPS = [
    "Half your plate sabzi or salad, a quarter protein, a quarter roti or rice.",
    "Chai with 2 tsp sugar, 3 times a day, is ~200 kcal. Try cutting it to 1 tsp this week.",
    "Walk 10 to 15 minutes after lunch and dinner. It lowers blood sugar spikes and adds ~3,000 steps.",
    "Add a protein to every meal: eggs, curd, paneer, chicken, dal or soya.",
    "Restaurant gravies hide 2 to 3 tbsp oil. Prefer tandoori or tikka over butter or makhani dishes.",
    "Weigh yourself in the morning after the loo, before food. Watch the weekly trend, not single days.",
    "Late-night snack? Go for roasted chana, makhana, curd or a boiled egg instead of namkeen.",
    "Sleep under 6 hours makes you hungrier the next day. Aim for 7+.",
  ];

  function meterHTML(label, val, goal, unit, overIsBad) {
    const pct = Math.min(100, goal ? (val / goal) * 100 : 0);
    const over = overIsBad && val > goal;
    const right = over ? `<b class="num">${fmt(val - goal)}${unit} over</b>` : `<span class="num"><b>${fmt(val)}</b> / ${fmt(goal)}${unit}</span>`;
    return `<div class="meter"><div class="meter-head"><span>${label}</span>${right}</div><div class="bar ${over ? "over" : ""}" role="progressbar" aria-label="${label}" aria-valuenow="${Math.round(val)}" aria-valuemax="${goal}"><i style="width:${pct}%"></i></div></div>`;
  }

  function viewToday() {
    const T = targets(), s = totals(), d = day();
    const left = T.kcal - s.kcal;
    const burn = (d.workouts || []).reduce((a, w) => a + w.kcal, 0);
    const byMeal = MEALS.map(([k, n]) => [k, n, d.foods.filter((f) => f.meal === k)]).filter(([, , l]) => l.length);
    const sug = viewDay === todayKey() ? suggestions(left, T.protein - s.p) : [];
    const tip = TIPS[(dateOf(viewDay).getDate() + dateOf(viewDay).getMonth()) % TIPS.length];
    return `
      <section class="card" aria-label="Calories">
        <div class="hero ${left < 0 ? "over" : ""}"><span class="big num">${fmt(Math.abs(left))}</span><span class="label">${left < 0 ? "kcal over" : "kcal left"} of ${fmt(T.kcal)}</span></div>
        ${meterHTML("Calories", s.kcal, T.kcal, "", true)}
        ${meterHTML("Protein", s.p, T.protein, " g", false)}
        ${meterHTML("Steps", d.steps || 0, T.steps, "", false)}
      </section>
      <section class="card" aria-label="Body and habits">
        <div class="chips">
          ${chip("weight", d.weight ? fmt1(d.weight) : "–", "kg")}
          ${chip("steps", d.steps ? (d.steps >= 1000 ? fmt1(d.steps / 1000) + "k" : fmt(d.steps)) : "–", "steps")}
          ${chip("water", d.water ? fmt1(d.water) : "–", `of ${T.water} glasses`)}
          ${chip("sleep", d.sleep ? fmt1(d.sleep) : "–", "hrs sleep")}
        </div>
        ${(d.workouts || []).length ? `<p class="small muted" style="margin:10px 0 0">Activity: ${d.workouts.map((w) => `${w.min} min ${esc(w.type)}`).join(", ")} · ~${fmt(burn)} kcal burned (not added to your budget)</p>` : ""}
      </section>
      <section class="card" aria-label="Food log">
        <h2>Food</h2>
        ${byMeal.length ? byMeal.map(([k, n, list]) => `
          <div class="meal"><div class="meal-head"><span>${n}</span><span class="num">${fmt(list.reduce((a, f) => a + f.kcal, 0))} kcal</span></div>
          ${list.map((f) => `<button class="entry" data-entry="${f.id}"><span class="name">${esc(f.name)}<small>${fmt1(f.servings)} × ${esc(f.unit)}</small></span><span class="kc">${fmt(f.kcal)}<small>${fmt1(f.p)} g P</small></span></button>`).join("")}
          </div>`).join("") : `<div class="empty"><b>Nothing logged ${viewDay === todayKey() ? "yet today" : "this day"}</b>Tap the mic and say something like<br>“2 roti, dal and chicken curry for lunch”.</div>`}
      </section>
      ${sug.length ? `<section class="card" aria-label="Suggestions"><h2>High-protein picks that fit (${fmt(left)} kcal left)</h2><div class="suggest">${sug.map((f) => `<button class="pill" data-suggest="${f.id}">${esc(f.name)} <small>${fmt(f.kcal)} kcal · ${fmt1(f.p)} g</small></button>`).join("")}</div></section>` : ""}
      <section class="card"><h2>Tip</h2><div class="tip">${esc(tip)}</div></section>`;
  }
  const chip = (kind, v, k) => `<button class="chip" data-fact="${kind}"><span class="v num">${v}</span><span class="k">${k}</span></button>`;

  // ---------- Progress ----------
  function series() {
    const keys = Object.keys(state.days).sort();
    const weights = keys.filter((k) => state.days[k].weight).map((k) => ({ k, v: state.days[k].weight }));
    return { keys, weights };
  }
  function trend(weights) {
    const recent = weights.filter((w) => (dateOf(todayKey()) - dateOf(w.k)) / 864e5 <= 28);
    if (recent.length < 3) return null;
    const xs = recent.map((w) => dateOf(w.k) / 864e5), ys = recent.map((w) => w.v);
    const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
    let num = 0, den = 0;
    xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
    if (!den) return null;
    return { perWeek: (num / den) * 7, span: xs[xs.length - 1] - xs[0] };
  }
  function streak() {
    let n = 0, k = todayKey();
    if (!(state.days[k] && state.days[k].foods.length)) k = addDays(k, -1);
    while (state.days[k] && state.days[k].foods.length) { n++; k = addDays(k, -1); }
    return n;
  }
  function last(n) { const out = []; for (let i = n - 1; i >= 0; i--) out.push(addDays(todayKey(), -i)); return out; }

  function viewProgress() {
    const T = targets(), p = state.profile;
    const { weights } = series();
    const cur = weights.length ? weights[weights.length - 1].v : p.startWeight;
    const lost = p.startWeight - cur, toGo = cur - p.goalWeight;
    const tr = trend(weights);
    let eta = "Log weight 3+ times to see";
    if (tr && tr.span >= 6) {
      if (tr.perWeek < -0.05 && toGo > 0) {
        const weeks = toGo / -tr.perWeek, d = new Date(); d.setDate(d.getDate() + weeks * 7);
        eta = d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
      } else if (toGo <= 0) eta = "Reached 🎉"; else eta = "Not trending down yet";
    }
    const w7 = last(7).filter((k) => state.days[k] && state.days[k].foods.length);
    const avgK = w7.length ? w7.reduce((a, k) => a + totals(k).kcal, 0) / w7.length : 0;
    const avgP = w7.length ? w7.reduce((a, k) => a + totals(k).p, 0) / w7.length : 0;
    const st7 = last(7).filter((k) => state.days[k] && state.days[k].steps);
    const avgS = st7.length ? st7.reduce((a, k) => a + state.days[k].steps, 0) / st7.length : 0;
    const bmi = cur / (p.heightCm / 100) ** 2;
    const rows = last(14).reverse().map((k) => { const d = state.days[k] || { foods: [] }, t = totals(k); return `<tr><td>${shortDate(k)}</td><td>${d.foods.length ? fmt(t.kcal) : "–"}</td><td>${d.foods.length ? fmt(t.p) : "–"}</td><td>${d.steps ? fmt(d.steps) : "–"}</td><td>${d.weight ? fmt1(d.weight) : "–"}</td></tr>`; }).join("");
    return `
      <div class="tiles">
        <div class="tile"><div class="k">Current weight</div><div class="v num">${fmt1(cur)} kg</div><div class="s">BMI ${fmt1(bmi)} (Asian healthy: under 23)</div></div>
        <div class="tile"><div class="k">${lost >= 0 ? "Lost so far" : "Gained"}</div><div class="v num">${fmt1(Math.abs(lost))} kg</div><div class="s">${toGo > 0 ? fmt1(toGo) + " kg to goal (" + fmt1(p.goalWeight) + ")" : "Goal reached"}</div></div>
        <div class="tile"><div class="k">Trend</div><div class="v num">${tr && tr.span >= 6 ? (tr.perWeek > 0 ? "+" : "") + fmt1(tr.perWeek) + " kg/wk" : "–"}</div><div class="s">Goal ETA: ${eta}</div></div>
        <div class="tile"><div class="k">Logging streak</div><div class="v num">${streak()} day${streak() === 1 ? "" : "s"}</div><div class="s">Consistency beats perfection</div></div>
      </div>
      <section class="card"><h2>Weight (kg)</h2><div id="wChart"></div>${weights.length < 2 ? `<p class="muted small">Say “weight 81.6” each morning to build your trend.</p>` : ""}</section>
      <section class="card"><h2>Calories, last 14 days</h2><p class="small muted" style="margin:-4px 0 6px">Dashed line = your ${fmt(T.kcal)} kcal target</p><div id="kChart"></div>
        <p class="small muted" style="margin:8px 0 0">7-day average: <b class="num">${w7.length ? fmt(avgK) : "–"}</b> kcal (target ${fmt(T.kcal)}) · protein <b class="num">${w7.length ? fmt(avgP) : "–"}</b> g (target ${T.protein}) · steps <b class="num">${st7.length ? fmt(avgS) : "–"}</b></p>
        <details><summary>Show as table</summary><table><thead><tr><th>Day</th><th>kcal</th><th>Protein</th><th>Steps</th><th>Weight</th></tr></thead><tbody>${rows}</tbody></table></details>
      </section>`;
  }

  // Charts: plain SVG, single series each, recessive grid, crosshair / per-bar tooltips.
  const tipEl = () => $("#tooltip");
  function showTip(x, y, strong, sub) {
    const el = tipEl(); el.hidden = false; el.innerHTML = "";
    const s = document.createElement("strong"); s.textContent = strong; el.appendChild(s);
    el.appendChild(document.createTextNode(sub));
    const r = el.getBoundingClientRect();
    el.style.left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2)) + "px";
    el.style.top = Math.max(8, y - r.height - 14) + "px";
  }
  const hideTip = () => (tipEl().hidden = true);

  function niceTicks(min, max, n = 4) {
    const step0 = (max - min) / n, mag = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
    for (let v = lo; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
    return out;
  }

  function bindCharts() {
    const W = 340, H = 190, L = 34, R = 10, Tp = 12, B = 24;
    const p = state.profile;
    // Weight line
    const { weights } = series();
    const wEl = $("#wChart");
    if (weights.length) {
      const pts = weights.slice(-90);
      const x0 = dateOf(pts[0].k) / 864e5, x1 = Math.max(x0 + 7, dateOf(pts[pts.length - 1].k) / 864e5);
      const vals = pts.map((d) => d.v).concat([p.goalWeight]);
      const ticks = niceTicks(Math.min(...vals) - 0.5, Math.max(...vals) + 0.5);
      const y0 = ticks[0], y1 = ticks[ticks.length - 1];
      const X = (k) => L + ((dateOf(k) / 864e5 - x0) / (x1 - x0)) * (W - L - R);
      const Y = (v) => Tp + (1 - (v - y0) / (y1 - y0)) * (H - Tp - B);
      const path = pts.map((d, i) => (i ? "L" : "M") + X(d.k).toFixed(1) + " " + Y(d.v).toFixed(1)).join(" ");
      wEl.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight over time, latest ${fmt1(pts[pts.length - 1].v)} kg, goal ${fmt1(p.goalWeight)} kg">
        ${ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`).join("")}
        <line class="ref" x1="${L}" x2="${W - R}" y1="${Y(p.goalWeight)}" y2="${Y(p.goalWeight)}"/>
        <text x="${W - R}" y="${Y(p.goalWeight) - 5}" text-anchor="end">Goal ${fmt1(p.goalWeight)}</text>
        <text x="${L}" y="${H - 6}">${shortDate(pts[0].k)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${shortDate(keyOf(new Date(x1 * 864e5)))}</text>
        <path class="line" d="${path}"/>
        <line class="cross" id="wCross" y1="${Tp}" y2="${H - B}" visibility="hidden"/>
        ${pts.map((d) => `<circle class="dot" cx="${X(d.k)}" cy="${Y(d.v)}" r="4"/>`).join("")}
        <rect class="hit" x="${L}" y="0" width="${W - L - R}" height="${H}"/>
      </svg>`;
      const svg = wEl.querySelector("svg"), cross = svg.querySelector("#wCross");
      const move = (e) => {
        const r = svg.getBoundingClientRect(), sx = ((e.clientX - r.left) / r.width) * W;
        let best = pts[0]; for (const d of pts) if (Math.abs(X(d.k) - sx) < Math.abs(X(best.k) - sx)) best = d;
        cross.setAttribute("x1", X(best.k)); cross.setAttribute("x2", X(best.k)); cross.setAttribute("visibility", "visible");
        showTip(r.left + (X(best.k) / W) * r.width, r.top + (Y(best.v) / H) * r.height, `${fmt1(best.v)} kg`, dateOf(best.k).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }));
      };
      svg.addEventListener("pointermove", move); svg.addEventListener("pointerdown", move);
      svg.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); hideTip(); });
    }
    // Calorie bars
    const T = targets(), days = last(14);
    const data = days.map((k) => ({ k, v: state.days[k] && state.days[k].foods.length ? totals(k).kcal : 0, p: totals(k).p }));
    const ticks = niceTicks(0, Math.max(T.kcal * 1.15, ...data.map((d) => d.v)));
    const top = ticks[ticks.length - 1];
    const Y = (v) => Tp + (1 - v / top) * (H - Tp - B);
    const slot = (W - L - R) / days.length, bw = Math.max(6, slot - 2 - 6);
    const bar = (x, y, w, h) => { const r = Math.min(4, h, w / 2); return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`; };
    $("#kChart").innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily calories for the last 14 days against a ${fmt(T.kcal)} kcal target">
      ${ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${t >= 1000 ? t / 1000 + "k" : t}</text>`).join("")}
      ${data.map((d, i) => { const x = L + i * slot + (slot - bw) / 2, h = Y(0) - Y(d.v); return d.v ? `<path class="barm ${d.k === todayKey() ? "dim" : ""}" d="${bar(x, Y(d.v), bw, h)}"/>` : ""; }).join("")}
      <line class="ref" x1="${L}" x2="${W - R}" y1="${Y(T.kcal)}" y2="${Y(T.kcal)}"/>
      <line class="axis" x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}"/>
      ${data.map((d, i) => (i % 3 === 0 || i === days.length - 1) ? `<text x="${L + i * slot + slot / 2}" y="${H - 6}" text-anchor="middle">${dateOf(d.k).getDate()}</text>` : "").join("")}
      ${data.map((d, i) => `<rect class="hit" data-i="${i}" x="${L + i * slot}" y="${Tp}" width="${slot}" height="${H - Tp - B}"/>`).join("")}
    </svg>`;
    const ksvg = $("#kChart svg");
    const kmove = (e) => {
      const i = e.target.dataset && e.target.dataset.i; if (i == null) return hideTip();
      const d = data[+i], r = e.target.getBoundingClientRect();
      showTip(r.left + r.width / 2, r.top + (d.v ? (Y(d.v) - Tp) / (H - Tp - B) * r.height : r.height * 0.8), d.v ? `${fmt(d.v)} kcal` : "Not logged",
        `${d.v ? fmt(d.p) + " g protein · " : ""}${dateOf(d.k).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}${d.k === todayKey() ? " (so far)" : ""}`);
    };
    ksvg.addEventListener("pointermove", kmove); ksvg.addEventListener("pointerdown", kmove); ksvg.addEventListener("pointerleave", hideTip);
  }

  // ---------- Settings ----------
  function viewSettings() {
    const p = state.profile, T = targets(), s = state.settings, o = state.overrides;
    const field = (id, label, val, attrs = "", hint = "") => `<div class="field"><label for="${id}">${label}${hint ? `<small>${hint}</small>` : ""}</label><input id="${id}" name="${id}" value="${val ?? ""}" ${attrs}></div>`;
    return `
      <section class="card"><h2>Your targets</h2>
        <div class="hero"><span class="big num" style="font-size:34px">${fmt(T.kcal)}</span><span class="label">kcal / day</span></div>
        <p class="small muted" style="margin:6px 0 0">Burn estimate ${fmt(T.tdee)} kcal (BMR ${fmt(T.bmr)} × ${p.activity}) − ${fmt((p.ratePerWeek * 7700) / 7)} for ${p.ratePerWeek} kg/week loss. Protein ${T.protein} g keeps muscle while you cut.</p>
        <form id="tgt">
          ${field("kcal", "Calorie target", o.kcal || "", `type="number" inputmode="numeric" placeholder="${T.autoKcal}"`, "Leave blank for auto")}
          ${field("protein", "Protein target (g)", o.protein || "", `type="number" inputmode="numeric" placeholder="${T.autoProtein}"`, "Leave blank for auto")}
          ${field("steps", "Steps goal", o.steps, `type="number" inputmode="numeric"`)}
          ${field("water", "Water goal (glasses)", o.water, `type="number" inputmode="numeric"`)}
        </form>
      </section>
      <section class="card"><h2>Profile</h2>
        <form id="prof">
          <div class="field"><label for="sex">Sex</label><select id="sex" name="sex"><option value="male" ${p.sex === "male" ? "selected" : ""}>Male</option><option value="female" ${p.sex === "female" ? "selected" : ""}>Female</option></select></div>
          ${field("age", "Age", p.age, 'type="number" inputmode="numeric"')}
          ${field("heightCm", "Height (cm)", p.heightCm, 'type="number" inputmode="decimal"', "1 inch = 2.54 cm, e.g. 5′11″ ≈ 180 cm")}
          ${field("startWeight", "Starting weight (kg)", p.startWeight, 'type="number" inputmode="decimal" step="0.1"')}
          ${field("goalWeight", "Goal weight (kg)", p.goalWeight, 'type="number" inputmode="decimal" step="0.1"')}
          <div class="field"><label for="activity">Daily activity</label><select id="activity" name="activity">
            ${[[1.2, "Desk, little walking"], [1.3, "Desk + some walking"], [1.45, "10k steps most days"], [1.6, "Active job / training"]].map(([v, n]) => `<option value="${v}" ${p.activity == v ? "selected" : ""}>${n}</option>`).join("")}</select></div>
          <div class="field"><label for="ratePerWeek">Loss pace</label><select id="ratePerWeek" name="ratePerWeek">
            ${[[0.25, "Gentle (0.25 kg/wk)"], [0.5, "Steady (0.5 kg/wk)"], [0.75, "Fast (0.75 kg/wk)"]].map(([v, n]) => `<option value="${v}" ${p.ratePerWeek == v ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        </form>
      </section>
      <section class="card"><h2>Voice</h2>
        <form id="voice">
          <div class="field"><label for="speak">Speak replies out loud</label><input type="checkbox" id="speak" name="speak" ${s.speak ? "checked" : ""}></div>
          <div class="field"><label for="autoSave">Save voice logs instantly<small>Off = review each one before saving. Say “undo” to remove the last log.</small></label><input type="checkbox" id="autoSave" name="autoSave" ${s.autoSave ? "checked" : ""}></div>
          <div class="field"><label for="lang">Accent</label><select id="lang" name="lang">${[["en-IN", "English (India)"], ["en-GB", "English (UK)"], ["en-US", "English (US)"]].map(([v, n]) => `<option value="${v}" ${s.lang === v ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        </form>
        <p class="small muted">${SR ? "Voice input is available in this browser." : "This browser has no built-in voice input. Use the keyboard mic in the text box instead."}</p>
      </section>
      <section class="card"><h2>Foods</h2>
        <div class="stack"><input id="foodSearch" type="search" placeholder="Search ${allFoods().length} foods"></div>
        <div class="food-list" id="foodList">${foodRows("")}</div>
        <div class="btn-row" style="margin-top:10px"><button class="btn small-btn" id="addFood">+ Add your own food</button></div>
      </section>
      <section class="card"><h2>Your data</h2>
        <p class="small muted" style="margin-top:0">Everything is stored only on this phone. Export a backup now and then.</p>
        <div class="btn-row"><button class="btn small-btn" id="exportBtn">Export backup</button><label class="btn small-btn" style="text-align:center">Import backup<input type="file" id="importFile" accept="application/json" hidden></label><button class="btn small-btn danger" id="resetBtn">Erase all</button></div>
      </section>
      <p class="small muted" style="text-align:center">Calorie values are estimates for typical Indian servings. Not medical advice.</p>`;
  }
  function foodRows(q) {
    q = q.trim().toLowerCase();
    const list = allFoods().filter((f) => !q || f.name.toLowerCase().includes(q) || f.aliases.some((a) => a.includes(q))).slice(0, 60);
    return list.map((f) => `<div class="row"><div class="name">${esc(f.name)}<small>${esc(f.unit)} · say “${esc(f.aliases[0])}”</small></div><span class="num small">${fmt(f.kcal)} kcal · ${fmt1(f.p)} g</span>${f.id[0] === "c" ? `<button class="x" data-delfood="${f.id}" aria-label="Delete ${esc(f.name)}">×</button>` : ""}</div>`).join("") || `<p class="muted small">No match. Add it as your own food.</p>`;
  }
  function bindSettings() {
    const num = (v) => (v === "" ? null : parseFloat(v));
    $("#tgt").oninput = (e) => { const t = e.target; state.overrides[t.name] = num(t.value); save(); };
    $("#tgt").onchange = () => render();
    $("#prof").onchange = (e) => { const t = e.target; state.profile[t.name] = t.name === "sex" ? t.value : parseFloat(t.value); save(); render(); };
    $("#voice").onchange = (e) => { const t = e.target; state.settings[t.name] = t.type === "checkbox" ? t.checked : t.value; save(); };
    $("#foodSearch").oninput = (e) => ($("#foodList").innerHTML = foodRows(e.target.value));
    $("#foodList").onclick = (e) => { const b = e.target.closest("[data-delfood]"); if (b) { state.customFoods = state.customFoods.filter((f) => f.id !== b.dataset.delfood); save(); render(); } };
    $("#addFood").onclick = () => openCustomFood("", () => { closeSheet(); render(); });
    $("#exportBtn").onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: "application/json" }));
      a.download = `leanlog-backup-${todayKey()}.json`; a.click();
    };
    $("#importFile").onchange = async (e) => {
      try { const s = JSON.parse(await e.target.files[0].text()); if (!s.days) throw new Error("not a LeanLog backup"); localStorage.setItem(KEY, JSON.stringify(s)); state = load(); render(); toast("Backup restored."); }
      catch (err) { toast("Import failed: " + err.message); }
    };
    $("#resetBtn").onclick = () => { if (confirm("Erase all LeanLog data on this phone? This can't be undone.")) { localStorage.removeItem(KEY); state = load(); render(); } };
  }

  // ---------- Wiring ----------
  // Show unexpected errors on screen instead of failing silently.
  window.addEventListener("error", (e) => toast("Something went wrong: " + (e.message || "unknown error")));
  window.addEventListener("unhandledrejection", (e) => toast("Something went wrong: " + ((e.reason && e.reason.message) || e.reason)));
  $("#mic").onclick = () => { if (listening) { try { rec && rec.stop(); } catch (_) { setListening(false); } } else startListening(); };
  $("#textForm").onsubmit = (e) => { e.preventDefault(); const v = $("#textInput").value.trim(); if (!v) return; $("#textInput").value = ""; $("#textInput").blur(); hideLive(); handleInput(v, false); };
  $("#prevDay").onclick = () => { viewDay = addDays(viewDay, -1); render(); };
  $("#nextDay").onclick = () => { if (viewDay < todayKey()) { viewDay = addDays(viewDay, 1); render(); } };
  $("#dateLabel").onclick = () => { viewDay = todayKey(); render(); };
  $("#backdrop").onclick = closeSheet;
  document.querySelector(".tabs").onclick = (e) => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; hideTip(); render(); window.scrollTo(0, 0); } };
  $("#view").addEventListener("click", (e) => {
    const en = e.target.closest("[data-entry]"); if (en) return openEntry(day().foods.find((f) => f.id === en.dataset.entry));
    const fc = e.target.closest("[data-fact]"); if (fc) return openFact(fc.dataset.fact);
    const sg = e.target.closest("[data-suggest]");
    if (sg) { const f = allFoods().find((x) => x.id === sg.dataset.suggest); openConfirm({ text: "", meal: Parser.mealForTime(new Date()), items: [{ foodId: f.id, name: f.name, unit: f.unit, servings: 1, kcal: f.kcal, p: f.p }], unknown: [], facts: [] }); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && tab === "today") render(); });
  if (window.speechSynthesis) speechSynthesis.getVoices();
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  render();
  if (state.needsSetup) openSetup();

  // First run: ask for the numbers the targets are based on. Nothing personal ships in the code.
  function openSetup() {
    sheet(`
      <h3>Welcome to LeanLog</h3>
      <p class="muted small">Four numbers to set your calorie and protein targets. They stay on this phone.</p>
      <form class="stack" id="setup">
        <div class="seg" role="group" aria-label="Sex"><button type="button" data-sex="male" aria-pressed="true">Male</button><button type="button" data-sex="female" aria-pressed="false">Female</button></div>
        <input name="age" type="number" inputmode="numeric" placeholder="Age" min="14" max="90" required>
        <div class="grid2"><input name="ft" type="number" inputmode="numeric" placeholder="Height: feet" min="4" max="7" required><input name="inch" type="number" inputmode="numeric" placeholder="inches" min="0" max="11" value="0"></div>
        <input name="weight" type="number" inputmode="decimal" step="0.1" placeholder="Current weight (kg)" min="30" max="250" required>
        <input name="goal" type="number" inputmode="decimal" step="0.1" placeholder="Goal weight (kg), optional" min="30" max="250">
        <p class="muted small" style="margin:0">No goal yet? It will use a healthy weight for Indians (BMI 22.5).</p>
        <div class="actions"><button class="btn primary">Set my targets</button></div>
      </form>`);
    let sex = "male";
    $("#sheet").onclick = (e) => { const b = e.target.closest("[data-sex]"); if (b) { sex = b.dataset.sex; $("#sheet").querySelectorAll("[data-sex]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); } };
    $("#setup").onsubmit = (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const heightCm = Math.round((+f.ft * 12 + +(f.inch || 0)) * 2.54);
      const w = +f.weight;
      const healthy = Math.round(22.5 * (heightCm / 100) ** 2);
      const goal = f.goal ? +f.goal : Math.min(w, healthy);
      Object.assign(state.profile, { sex, age: +f.age, heightCm, startWeight: w, goalWeight: goal });
      day(todayKey()).weight = w;
      state.needsSetup = false;
      save(); closeSheet(); render();
      const T = targets();
      toast(`Your targets: ${fmt(T.kcal)} kcal and ${T.protein} g protein a day. Tap the mic to log your first meal.`);
    };
  }
})();
