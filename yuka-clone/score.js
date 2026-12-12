// Logica di punteggio in stile Yuka: 60% qualità nutrizionale, 30% additivi, 10% biologico.
(function (root) {
  // Additivi a rischio (codici E). high = rischio elevato, mod = moderato, low = limitato.
  const HIGH = ['e102','e110','e120','e123','e124','e127','e129','e131','e132','e133','e142','e150c','e150d','e171','e173','e249','e250','e251','e252','e320','e321','e924a','e924b','e951','e954','e955','e1105'];
  const MOD = ['e104','e122','e133','e150b','e155','e160b','e210','e211','e212','e213','e220','e221','e222','e223','e224','e226','e227','e228','e407','e450','e451','e452','e338','e339','e340','e341','e621','e622','e623','e627','e631','e635','e407a','e433','e435','e436','e466','e476','e481','e482','e950','e952','e953','e961','e962'];
  const HIGH_SET = new Set(HIGH), MOD_SET = new Set(MOD);

  function additiveRisk(tag) {
    const code = tag.replace(/^[a-z]{2}:/, '').toLowerCase();
    if (HIGH_SET.has(code)) return 'high';
    if (MOD_SET.has(code)) return 'mod';
    return 'low';
  }

  function nutrientCriteria(n) {
    // soglie per 100 g (stile Nutri-Score semplificato). Restituisce [{key,label,value,unit,kind,level,text}]
    const out = [];
    const neg = (key, label, v, unit, th) => {
      if (v == null || isNaN(v)) return;
      let level = 'ok', pts = 0;
      if (v > th[3]) { level = 'bad'; } else if (v > th[2]) { level = 'med'; } else if (v > th[1]) { level = 'good'; } else { level = 'ex'; }
      out.push({ key, label, value: v, unit, kind: 'neg', level });
    };
    const pos = (key, label, v, unit, th) => {
      if (v == null || isNaN(v)) return;
      let level = v >= th[1] ? 'ex' : v >= th[0] ? 'good' : 'na';
      out.push({ key, label, value: v, unit, kind: 'pos', level });
    };
    neg('energy', 'Energia', n.energy_kcal, 'kcal', [0, 80, 335, 500]);
    neg('sugars', 'Zuccheri', n.sugars, 'g', [0, 4.5, 13.5, 22.5]);
    neg('sat', 'Grassi saturi', n.saturated, 'g', [0, 1, 4, 7]);
    neg('salt', 'Sale', n.salt, 'g', [0, 0.3, 1.2, 1.8]);
    pos('fiber', 'Fibre', n.fiber, 'g', [1.9, 3.7]);
    pos('protein', 'Proteine', n.protein, 'g', [3.2, 8]);
    return out;
  }

  const NUTRI_FALLBACK = { a: 100, b: 75, c: 50, d: 25, e: 0 };

  function nutritionScore(p) {
    const n = p.nutriments || {};
    const ns = p.nutriscore_score != null ? p.nutriscore_score : n['nutrition-score-fr_100g'];
    if (typeof ns === 'number' && !isNaN(ns)) {
      // nutriscore va circa da -15 (ottimo) a +40 (pessimo)
      return Math.max(0, Math.min(100, Math.round(((40 - ns) / 55) * 100)));
    }
    const g = (p.nutriscore_grade || p.nutrition_grades || '').toLowerCase();
    if (NUTRI_FALLBACK[g] != null) return NUTRI_FALLBACK[g];
    return null;
  }

  function rating(score) {
    if (score == null) return { id: 'na', label: 'Non valutabile' };
    if (score >= 75) return { id: 'ex', label: 'Eccellente' };
    if (score >= 50) return { id: 'good', label: 'Buono' };
    if (score >= 25) return { id: 'med', label: 'Mediocre' };
    return { id: 'bad', label: 'Scadente' };
  }


  // ---------- Cosmetici (analisi INCI) ----------
  // [regex su nome INCI minuscolo, rischio, nota]. Elenco indicativo scritto a mano, non una fonte regolatoria.
  const COSMETIC_RULES = [
    [/formaldehyde|quaternium-15|dmdm hydantoin|imidazolidinyl urea|diazolidinyl urea|bronopol|2-bromo-2-nitropropane/, 'high', 'Rilascia formaldeide (allergizzante, cancerogeno)'],
    [/methylisothiazolinone|methylchloroisothiazolinone|benzisothiazolinone|octylisothiazolinone/, 'high', 'Forte allergizzante da contatto'],
    [/triclosan|triclocarban/, 'high', 'Interferente endocrino, antibiotico-resistenza'],
    [/\bbha\b|butylated hydroxyanisole/, 'high', 'Possibile interferente endocrino'],
    [/oxybenzone|benzophenone-3|octocrylene|homosalate|4-methylbenzylidene camphor|octinoxate|ethylhexyl methoxycinnamate/, 'high', 'Filtro UV sospetto interferente endocrino'],
    [/propylparaben|butylparaben|isopropylparaben|isobutylparaben|benzylparaben/, 'high', 'Parabene a catena lunga: interferente endocrino'],
    [/butylphenyl methylpropional|lilial|hydroxyisohexyl 3-cyclohexene carboxaldehyde|lyral|hicc/, 'high', 'Fragranza allergizzante / tossica per la riproduzione'],
    [/phthalate|\bdbp\b|\bdehp\b/, 'high', 'Ftalato: interferente endocrino'],
    [/hydroquinone|resorcinol|toluene|\bci 7\d{4}\b|p-phenylenediamine|coal tar|thimerosal|mercury|lead acetate/, 'high', 'Sostanza irritante, allergizzante o tossica'],
    [/\bpeg-\d+.*\b(?:ether|castor)|ppg-\d+/, 'mod', 'Derivato etossilato: possibili impurità (diossano)'],
    [/methylparaben|ethylparaben/, 'mod', 'Parabene a catena corta: possibile allergizzante'],
    [/phenoxyethanol/, 'mod', 'Conservante irritante a dosi elevate'],
    [/sodium lauryl sulfate|sodium laureth sulfate|ammonium lauryl sulfate/, 'mod', 'Tensioattivo irritante'],
    [/^parfum$|^fragrance$|^aroma$/, 'mod', 'Fragranza: miscela non dichiarata, possibile allergizzante'],
    [/limonene|linalool|citronellol|geraniol|citral|eugenol|coumarin|cinnamal|benzyl salicylate|benzyl alcohol|farnesol|hexyl cinnamal|amyl cinnamal/, 'mod', 'Allergene delle fragranze'],
    [/\bbht\b|butylated hydroxytoluene/, 'mod', 'Antiossidante sospetto allergizzante'],
    [/diethanolamine|triethanolamine|cocamide dea|\bdea\b|\btea\b/, 'mod', 'Possibile formazione di nitrosammine'],
    [/alcohol denat|^alcohol$/, 'mod', 'Alcol seccante e irritante'],
    [/polyethylene|polypropylene|acrylates copolymer|nylon-12|\bptfe\b|carbomer/, 'mod', 'Polimero sintetico / possibile microplastica'],
    [/disodium edta|tetrasodium edta|\bedta\b/, 'mod', 'Chelante poco biodegradabile'],
    [/\bci \d{5}\b/, 'mod', 'Colorante sintetico'],
    [/propylene glycol|butylene glycol|dimethicone|cyclopentasiloxane|cyclohexasiloxane/, 'low', 'Rischio limitato (silicone o glicole)'],
    [/mineral oil|paraffinum liquidum|petrolatum/, 'low', 'Derivato del petrolio: poco biodegradabile'],
  ];

  function classifyIngredient(name) {
    const n = name.toLowerCase().trim();
    for (const [re, risk, note] of COSMETIC_RULES) if (re.test(n)) return { name: name.trim(), risk, note };
    return { name: name.trim(), risk: 'none', note: '' };
  }

  function parseInci(p) {
    const txt = p.ingredients_text || p.ingredients_text_en || p.ingredients_text_it || '';
    let list = txt.split(/[,;·•]|\s{2,}/).map(x => x.replace(/\(.*?\)/g, ' ').replace(/[*_.]/g, '').replace(/\s+/g, ' ').trim()).filter(x => x && x.length < 60);
    if (!list.length && p.ingredients_tags) list = p.ingredients_tags.map(t => t.replace(/^[a-z]{2}:/, '').replace(/-/g, ' '));
    return list;
  }

  function evaluateCosmetic(p) {
    const list = parseInci(p);
    if (!list.length) return { cosmetic: true, score: null, rating: rating(null), ingredients: [], noData: true };
    const seen = new Set();
    const ingredients = list.map(classifyIngredient).filter(i => !seen.has(i.name.toLowerCase()) && seen.add(i.name.toLowerCase()));
    const nHigh = ingredients.filter(i => i.risk === 'high').length;
    const nMod = ingredients.filter(i => i.risk === 'mod').length;
    const nLow = ingredients.filter(i => i.risk === 'low').length;
    const score = nHigh ? Math.max(0, 45 - 15 * (nHigh - 1) - 2 * nMod)
      : Math.max(30, 100 - 10 * nMod - 2 * nLow);
    return { cosmetic: true, score, rating: rating(score), ingredients, nHigh, nMod, nLow };
  }

  function evaluate(p) {
    if (p.__beauty) return evaluateCosmetic(p);
    const nut = nutritionScore(p);
    const addTags = p.additives_tags || [];
    const additives = addTags.map(t => ({ code: t.replace(/^[a-z]{2}:/, '').toUpperCase(), risk: additiveRisk(t) }));
    const nHigh = additives.filter(a => a.risk === 'high').length;
    const nMod = additives.filter(a => a.risk === 'mod').length;
    const nLow = additives.length - nHigh - nMod;
    const addScore = nHigh ? Math.max(0, 25 - 10 * (nHigh - 1)) : Math.max(0, 100 - 30 * Math.min(nMod, 3) - 5 * nLow);
    const labels = (p.labels_tags || []).join(' ');
    const organic = /(^|\s)en:(organic|eu-organic)(\s|$)/.test(labels) || /organic|biologic/.test(labels);

    let score;
    if (nut == null) score = null;
    else score = Math.round(nut * 0.6 + addScore * 0.3 + (organic ? 100 : 0) * 0.1);
    // come Yuka: additivo ad alto rischio => il prodotto non può essere "eccellente"
    if (score != null && nHigh) score = Math.min(score, 49);
    // bevande/alimenti con NOVA 4 non superano "buono" pieno? (lasciamo invariato, lo mostriamo come info)
    const criteria = nutrientCriteria({
      energy_kcal: num((p.nutriments || {})['energy-kcal_100g']),
      sugars: num((p.nutriments || {}).sugars_100g),
      saturated: num((p.nutriments || {})['saturated-fat_100g']),
      salt: num((p.nutriments || {}).salt_100g),
      fiber: num((p.nutriments || {}).fiber_100g),
      protein: num((p.nutriments || {}).proteins_100g),
    });
    return { score, rating: rating(score), nut, additives, addScore, organic, nHigh, nMod, nLow, criteria };
  }
  function num(v) { v = Number(v); return isNaN(v) ? null : v; }

  const api = { evaluate, evaluateCosmetic, rating, additiveRisk, nutritionScore };
  if (typeof module !== 'undefined') module.exports = api; else root.Score = api;
})(typeof window !== 'undefined' ? window : globalThis);
