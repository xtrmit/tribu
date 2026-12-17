/* Tribu — le dragon de la tribu (œuf, éclosion, bébé).
   Données synchronisées :
   - dragon  uid dragon:courant          { o (n° d'œuf), vacs: [{ d, f }] }   écrit par l'administrateur seulement
   - soin    uid soin:<membre>:<id>      { o, a, t }   a = rechauffer | manger | sortir | laver | soigner | calin | jouer | deposer
   - le nom vient d'un sondage du chat marqué { dragon: o }.
   Tout l'état (éclosion, besoins, humeur, départ, retour) est recalculé à l'identique sur chaque téléphone
   à partir des soins et de l'heure locale. Clips vidéo : dossier dragon/, gardés hors ligne après la première lecture. */
(function () {
  'use strict';
  const H = 3600e3, DIR = 'dragon/';
  const CACHE = 'tribu-dragon|' + location.pathname.replace(/[^/]*$/, '');
  const nom = id => (MEMBRES[id] || { nom: id || '?' }).nom;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- temps ---------- */
  const debutJour = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const lendemain = t => { const d = new Date(debutJour(t)); d.setDate(d.getDate() + 1); return d.getTime(); };
  const veille = t => { const d = new Date(debutJour(t)); d.setDate(d.getDate() - 1); return d.getTime(); };
  const hdec = t => { const d = new Date(t); return d.getHours() + d.getMinutes() / 60; };
  const estNuit = t => { const h = hdec(t); return h >= 22 || h < 7; };
  const hm = t => { const d = new Date(t); return d.getHours() + ' h ' + String(d.getMinutes()).padStart(2, '0'); };
  function heuresJour(a, b) { // heures de jour (7 h – 22 h) entre a et b
    let s = 0, t = a;
    while (t < b) { const d0 = debutJour(t), lo = Math.max(t, d0 + 7 * H), hi = Math.min(b, d0 + 22 * H); if (hi > lo) s += hi - lo; t = lendemain(t); }
    return s / H;
  }

  /* ---------- règles ---------- */
  const RG = { manger: { max: 2, ecart: 4 }, sortir: { max: 4, ecart: 2 }, soigner: { max: 2, ecart: 4 }, laver: { ecart: 6 }, calin: { perso: 1 }, jouer: { perso: 1 } };
  const ACTIONS = [['manger', 'Nourrir'], ['sortir', 'Sortir'], ['laver', 'Laver'], ['soigner', 'Soigner'], ['calin', 'Câlin'], ['jouer', 'Jouer']];
  const HUMEUR = { content: ['😊', 'Content'], affame: ['😤', 'Affamé'], besoin: ['😬', 'Besoin de sortir'], sale: ['🫣', 'Sale'], malade: ['🤒', 'Malade'], endormi: ['😴', 'Endormi'] };
  // Croissance (v0.16) : 30 bons jours (au moins la moitié des besoins) pour devenir ado, 30 de plus pour devenir adulte.
  // Un jour raté ne compte pas mais ne remet pas le compteur à zéro ; le dragon ne rétrécit jamais.
  const AGES = [{ k: 'bebe', n: 'Bébé', p: '', vig: 'vignette', def: 'Bébé dragon' }, { k: 'ado', n: 'Ado', p: 'ado-', vig: 'vignette-ado', def: 'Jeune dragon' }, { k: 'adulte', n: 'Adulte', p: 'adulte-', vig: 'vignette-adulte', def: 'Dragon' }];
  const PALIER = 30;
  const TEST = typeof ENV !== 'undefined' && ENV !== 'prod';

  let D = { o: '1', vacs: [] }, soins = [], sondage = null, votes = [];

  async function load() {
    const [dr, so, sd, vo] = await Promise.all([Sync.all('dragon'), Sync.all('soin'), Sync.all('sondage'), Sync.all('vote')]);
    const c = dr.find(x => x.uid === 'dragon:courant');
    D = c && c.data && c.data.o ? Object.assign({ vacs: [] }, c.data) : { o: '1', vacs: [] };
    soins = so.filter(x => x.data && x.data.o === D.o && x.data.a).map(x => ({ m: x.uid.split(':')[1], a: x.data.a, t: +x.data.t || x.maj })).sort((a, b) => a.t - b.t);
    sondage = sd.filter(x => x.data && x.data.dragon === D.o).sort((a, b) => (a.data.at || 0) - (b.data.at || 0))[0] || null;
    votes = sondage ? vo.filter(v => v.data && v.data.s === sondage.uid) : [];
  }

  const enVac = t => (D.vacs || []).some(v => t >= v.d && (!v.f || t < v.f));
  function compte(a, de, a2) { return soins.filter(s => s.a === a && s.t >= de && s.t < a2).length; }
  function score(j) { // part des besoins remplis sur la journée commençant à j
    const f = lendemain(j);
    return (Math.min(2, compte('manger', j, f)) / 2 + Math.min(4, compte('sortir', j, f)) / 4 + Math.min(2, compte('soigner', j, f)) / 2) / 3;
  }

  function etat(now) {
    const E = { now, stade: 'oeuf', chauffeurs: {}, nom: '' };
    const vus = new Set();
    for (const s of soins) if (s.a === 'rechauffer') { vus.add(s.m); if (s.t >= debutJour(now)) E.chauffeurs[s.m] = true; if (!E.ne && ORDRE.length && ORDRE.every(m => vus.has(m))) E.ne = s.t; }
    E.dejaChauffe = [...vus];
    if (!E.ne && TEST && D.eclos) E.ne = D.eclos; // version de test : éclosion forcée par l'administrateur
    if (!E.ne) return E;
    E.stade = 'bebe';
    // nom : option en tête du sondage
    if (sondage) {
      const n = sondage.data.opts.map((_, i) => votes.filter(v => v.data.o === i).length);
      const best = Math.max(...n);
      E.nom = best > 0 ? sondage.data.opts[n.indexOf(best)] : '';
      E.sondage = { votes: votes.length };
    }
    // jours passés : départ et retour
    let parti = false, mauvais = 0, depots = 0, bons = 0;
    const j0 = debutJour(now);
    for (let j = lendemain(E.ne); j < j0; j = lendemain(j)) {
      if (enVac(j + 12 * H)) continue;
      if (!parti && score(j) >= 0.5) bons++;
      if (!parti) { mauvais = score(j) < 0.5 ? mauvais + 1 : 0; if (mauvais >= 2) { parti = true; depots = 0; mauvais = 0; } }
      else { depots = compte('deposer', j, lendemain(j)) ? depots + 1 : 0; if (depots >= 3) { parti = false; depots = 0; } }
    }
    if (parti && compte('deposer', j0, j0 + 24 * H)) { depots++; if (depots >= 3) parti = false; }
    E.bons = bons + (TEST ? +D.bonus || 0 : 0);
    E.ageAtteint = Math.min(2, Math.floor(E.bons / PALIER));
    E.age = Math.min(E.ageAtteint, +D.age || 0); // l'évolution est déclenchée par l'administrateur, tribu réunie
    E.pret = E.ageAtteint > E.age;
    E.parti = parti; E.depots = depots; E.depotAujourdhui = !!compte('deposer', j0, j0 + 24 * H);
    E.vac = enVac(now); E.nuit = estNuit(now);
    // aujourd'hui
    E.repas = compte('manger', j0, j0 + 24 * H); E.sorties = compte('sortir', j0, j0 + 24 * H); E.soins = compte('soigner', j0, j0 + 24 * H);
    E.last = {}; E.perso = {};
    for (const s of soins) { E.last[s.a] = s.t; (E.perso[s.m] = E.perso[s.m] || {})[s.a] = s.t; }
    const lav = Math.max(E.last.laver || 0, E.ne);
    E.proprete = Math.max(0, Math.min(100, Math.round(100 - 4 * heuresJour(lav, now) - 10 * soins.filter(s => s.a === 'jouer' && s.t > lav).length - 6 * soins.filter(s => s.a === 'sortir' && s.t > lav).length)));
    const tendresse = soins.filter(s => (s.a === 'calin' || s.a === 'jouer') && s.t > now - 24 * H).length;
    const hier = veille(now);
    const hierMauvais = hier > E.ne && !enVac(hier + 12 * H) && score(hier) < 0.5;
    E.bonheur = Math.max(0, Math.min(100, 40 + 12 * Math.min(4, tendresse) + 5 * (E.repas + E.sorties) - (hierMauvais ? 15 : 0)));
    // humeur
    const h = hdec(now), soigneAuj = compte('soigner', j0, j0 + 24 * H);
    const depuisSortie = heuresJour(Math.max(E.last.sortir || 0, E.ne, j0 + 7 * H), now);
    // Besoins (v0.15, plus expressif) : affamé dès 3 h de journée sans repas, besoin de sortir dès 3 h, sale sous 50 %,
    // malade si la veille s'est mal passée ou s'il est resté affamé et sale longtemps (6 h de plus) sans soin.
    const sansManger = heuresJour(Math.max(E.last.manger || 0, E.ne), now);
    const soigneRecemment = (E.last.soigner || 0) > now - 4 * H;
    const besoins = [];
    if (!E.nuit) {
      // v0.16.7 : il couve aussi quelque chose quand ses soins du jour sont en retard (aucun après 11 h, un seul après 17 h).
      const soinsEnRetard = (h >= 11 && soigneAuj === 0) || (h >= 17 && soigneAuj < 2);
      if ((hierMauvais && !soigneAuj) || soinsEnRetard || (sansManger >= 9 && E.proprete < 50 && !soigneRecemment)) besoins.push('malade');
      if (E.repas < 2 && sansManger >= 3) besoins.push('affame');
      if (E.sorties < 4 && depuisSortie >= 2) besoins.push('besoin');   // v0.16.7 : dès 2 h sans sortie (au lieu de 3 h)
      if (E.proprete < 50) besoins.push('sale');
    }
    E.besoins = besoins;
    // v0.16.7 : quand plusieurs besoins se cumulent, il les montre à tour de rôle (un par minute), pas seulement le plus urgent.
    E.humeur = E.nuit ? 'endormi' : besoins.length ? besoins[Math.floor(now / 60000) % besoins.length] : 'content';
    return E;
  }

  function dispo(E, k) { // '' si possible, sinon quand
    const r = RG[k], now = E.now;
    if (r.perso) { const l = (E.perso[me()] || {})[k]; return l && now - l < r.perso * H ? 'à ' + hm(l + r.perso * H) : ''; }
    if (k === 'laver' && (E.besoins || []).indexOf('sale') >= 0) return '';
    if (k === 'soigner' && (E.besoins || []).indexOf('malade') >= 0) return '';
    const nb = { manger: E.repas, sortir: E.sorties, soigner: E.soins }[k];
    if (r.max && nb >= r.max) return 'demain';
    const l = E.last[k]; if (l && now - l < r.ecart * H) return 'vers ' + hm(l + r.ecart * H);
    return '';
  }

  /* ---------- clips : gardés dans un cache, lus depuis un blob (lecture fluide, hors ligne) ---------- */
  const blobs = {};
  async function clip(n) {
    if (blobs[n]) return blobs[n];
    const url = DIR + n + '.mp4';
    let r;
    try { const c = await caches.open(CACHE); r = await c.match(url); if (!r) { r = await fetch(url); if (r.ok) await c.put(url, r.clone()); } }
    catch (e) { r = await fetch(url); }
    return (blobs[n] = URL.createObjectURL(await r.blob()));
  }
  let busy = false, boucleActuelle = '';
  async function setBoucle(n) {
    const v = $('dgLoop'); if (!v || !n) return;
    if (boucleActuelle === n && v.src) return;
    boucleActuelle = n;
    try { const u = await clip(n); if (boucleActuelle === n) { v.src = u; v.play().catch(() => {}); } } catch (e) {}
  }
  async function jouer(n, apres) {
    const top = $('dgTop'); if (!top || busy) return;
    busy = true; render();
    let fini = false;
    const finir = () => { if (fini) return; fini = true; clearTimeout(garde); top.classList.remove('on'); busy = false; if (apres) apres(); refresh(); };
    const garde = setTimeout(finir, 8000);
    try { top.src = await clip(n); } catch (e) { finir(); return; }
    top.onplaying = () => top.classList.add('on');
    top.onended = finir; top.onerror = finir;
    top.currentTime = 0; top.play().catch(finir);
  }

  /* ---------- rendu ---------- */
  const bar = (v, max) => { const p = Math.min(100, Math.round(v / max * 100)); return `<div class="dg-bar"><i class="${p < 50 ? 'bas' : ''}" style="width:${p}%"></i></div>`; };
  const IC = {
    manger: '<path d="M4 12h16a8 8 0 01-16 0z"/><path d="M9 8c0-2 1-3 1-4M13 8c0-2 1-3 1-4"/>',
    sortir: '<path d="M3 13c3-1 5-4 9-4s6 3 9 4"/><path d="M8 13l-2 5M16 13l2 5M12 9V5"/>',
    laver: '<circle cx="8" cy="8" r="3"/><circle cx="16" cy="10" r="2"/><circle cx="11" cy="16" r="4"/>',
    soigner: '<path d="M12 21s-8-5-8-11a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z"/><path d="M12 9v5M9.5 11.5h5"/>',
    calin: '<path d="M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z"/>',
    jouer: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16"/>'
  };
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
  let E = null;

  function scene(badge, extra, cls) {
    return `<div class="dg-stage${cls ? ' ' + cls : ''}"><video id="dgLoop" muted playsinline loop autoplay></video><video id="dgTop" class="dg-top" muted playsinline></video>${badge || ''}${extra || ''}</div>`;
  }
  function vueOeuf() {
    const n = E.dejaChauffe.length;
    const moi = E.chauffeurs[me()];
    return `<h1 class="dg-h1">L'œuf de la tribu</h1>${scene('<span class="dg-mood">🥚 Un œuf mystérieux</span>')}
      <p class="muted center dg-gap">Qu'y a-t-il dedans ? Il éclora quand toute la tribu l'aura réchauffé.</p>
      <div class="dg-warm">${ORDRE.map(m => `<span class="av m-${m}${E.dejaChauffe.indexOf(m) >= 0 ? ' fait' : ''}">${MEMBRES[m].ini}</span>`).join('')}</div>
      <button class="primary" data-dg="rechauffer"${moi || busy ? ' disabled' : ''}>${moi ? 'Tu l\'as déjà réchauffé aujourd\'hui' : 'Réchauffer l\'œuf'}</button>
      <p class="muted center dg-gap">${n} / 4 · une fois par jour chacun</p>${admin()}`;
  }
  function vueParti() {
    return `<h1 class="dg-h1">${esc(E.nom || 'Le dragon')} est parti…</h1>
      <div class="dg-stage"><img src="${DIR}lettre.jpg" alt="Le nid vide avec une lettre"></div>
      <div class="dg-lettre">« Je me sentais un peu seul… Je suis parti faire un tour. Si quelqu'un dépose à manger devant mon nid trois jours de suite, je reviendrai. — ${esc(E.nom || 'Votre dragon')} »</div>
      <p class="muted center">Jours de suite : ${E.depots} / 3</p>
      <button class="primary" data-dg="deposer"${E.depotAujourdhui ? ' disabled' : ''}>${E.depotAujourdhui ? 'Déjà déposé aujourd\'hui, à demain' : 'Déposer à manger devant le nid'}</button>${admin()}`;
  }
  function vueBebe() {
    const [emo, lbl] = HUMEUR[E.humeur];
    const hot = { affame: 'manger', besoin: 'sortir', sale: 'laver', malade: 'soigner' }[E.humeur];
    const bloque = busy || E.nuit || E.vac;
    const nomL = E.nom ? esc(E.nom) : AGES[E.age].def;
    const sous = E.vac ? 'Mode vacances' : 'Il est ' + hm(E.now);
    const nomInfo = !sondage ? `<button class="dg-link" data-dg="nommer">Lui trouver un nom →</button>`
      : (votes.length < ORDRE.length ? `<button class="dg-link" data-dg="chat">Sondage du nom en cours · ${votes.length}/${ORDRE.length} votes →</button>` : '');
    // Disposition « sur la scène » (v0.16.6) : jauges en pastilles en haut à droite, boutons en bas de la vidéo.
    const jauge = (n, v, max) => `<div class="dg-pill"><span>${n}</span>${bar(v, max)}</div>`;
    const pills = E.nuit || E.vac ? '' : `<div class="dg-ov dg-pills">${jauge('Repas', E.repas, 2)}${jauge('Sorties', E.sorties, 4)}${jauge('Soins', E.soins, 2)}${jauge('Propreté', E.proprete, 100)}${jauge('Bonheur', E.bonheur, 100)}</div>`;
    const acts = `<div class="dg-ov dg-acts">${ACTIONS.map(([k, l]) => { const d = bloque ? '' : dispo(E, k); return `<button class="dg-act${hot === k && !d && !bloque ? ' hot' : ''}" data-dg="${k}"${bloque || d ? ' disabled' : ''} aria-label="${l}${d ? ' (' + d + ')' : ''}">${svg(k)}<span>${l}</span></button>`; }).join('')}</div>`;
    return `${scene(`<span class="dg-mood">${emo} ${lbl}</span>`, (E.nuit ? '<span class="dg-zz">Nuit · besoins en pause</span>' : E.vac ? '<span class="dg-zz">Vacances · tout est en pause</span>' : '') + pills + acts, 'b')}
      ${croissance()}
      <div class="dg-name"><b>${nomL}</b><span class="muted">${sous}</span></div>${nomInfo}
      <div class="dg-ages">${AGES.map((a, i) => `<span class="${i < E.age ? 'past' : i === E.age ? 'now' : ''}">${i < E.age ? '✓ ' : ''}${a.n}</span>`).join('')}</div>
      ${E.nuit ? '<p class="muted center dg-gap">Il dort : on le laisse tranquille jusqu\'à 7 h.</p>' : ''}
      <h2 class="h3 dg-gap">Ses âges</h2>
      <div class="dg-album">${AGES.map((a, i) => i <= E.age ? `<div><img src="${DIR}${a.vig}.jpg" alt="">${a.n}</div>` : `<div><span class="lock">?</span>${a.n}</div>`).join('')}</div>
      <h2 class="h3 dg-gap">Les soigneurs de la semaine</h2>
      <div class="card dg-board">${tableau()}</div>${admin()}`;
  }
  function croissance() {
    if (E.pret) {
      const adm = ORDRE.find(m => estAdmin(m));
      return `<div class="dg-grow pret"><div class="l"><span>✨ Prêt à devenir ${AGES[E.age + 1].n.toLowerCase()} !</span><span>${PALIER} / ${PALIER} jours</span></div><div class="dg-bar dg-gbar"><i style="width:100%"></i></div>
        <small>${estAdmin(me()) ? 'Réunissez la tribu, montez le son, puis lancez l\'évolution : elle se jouera sur tous les téléphones où Tribu est ouvert.' : esc(nom(adm)) + ' lancera l\'évolution quand vous serez tous réunis. Gardez Tribu ouvert !'}</small>
        ${estAdmin(me()) ? '<button class="primary dg-evobtn" data-dg="evoluer">✨ Faire évoluer maintenant</button>' : ''}</div>`;
    }
    if (E.age >= 2) return `<div class="dg-grow"><div class="l"><span>Âge adulte atteint</span><span>🏆</span></div><div class="dg-bar dg-gbar"><i style="width:100%"></i></div><small>Il ne grandira plus et restera adulte.</small></div>`;
    const fait = E.bons - E.age * PALIER, reste = PALIER - fait;
    return `<div class="dg-grow"><div class="l"><span>Vers l'âge ${AGES[E.age + 1].n.toLowerCase()}</span><span><b>${fait}</b> / ${PALIER} jours</span></div><div class="dg-bar dg-gbar"><i style="width:${Math.round(fait / PALIER * 100)}%"></i></div>
      <small>Jours où la tribu a rempli au moins la moitié de ses besoins. Encore ${reste} jour${reste > 1 ? 's' : ''}.</small></div>`;
  }
  function tableau() {
    const d = new Date(debutJour(E.now)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const lundi = d.getTime();
    const c = {}; ORDRE.forEach(m => { c[m] = 0; });
    soins.forEach(s => { if (s.t >= lundi && c[s.m] != null) c[s.m]++; });
    const best = Math.max(...Object.values(c));
    return ORDRE.slice().sort((a, b) => c[b] - c[a]).map(m => `<div class="dg-row"><span class="av sm m-${m}">${MEMBRES[m].ini}</span><span class="n">${esc(nom(m))}${c[m] && c[m] === best ? ' 🏆' : ''}</span><span class="c">${c[m]} soin${c[m] > 1 ? 's' : ''}</span></div>`).join('');
  }
  function admin() {
    if (!estAdmin(me())) return '';
    const vac = enVac(Date.now());
    return `<div class="dg-admin"><span class="label">Administrateur</span>
      ${E.stade === 'bebe' ? `<button class="ghost" data-dg="vacances">${vac ? 'Terminer le mode vacances' : 'Mode vacances (tout mettre en pause)'}</button>` : ''}
      ${TEST ? `<span class="label">Version de test</span>${E.stade === 'oeuf' ? '<button class="ghost" data-dg="test-eclore">Test : faire éclore l\'œuf</button>' : `<button class="ghost" data-dg="test-jours">Test : +30 bons jours (${E.bons || 0} en tout)</button>`}` : ''}
      ${E.stade === 'bebe' ? '<button class="ghost" data-dg="evoapercu">Aperçu de l\'évolution (rien ne change)</button>' : ''}
      <button class="ghost danger" data-dg="recommencer">Recommencer à l'œuf</button></div>`;
  }
  function tuile() {
    const el = $('todayDragon'); if (!el) return;
    if (!me()) { el.innerHTML = ''; return; }
    let titre, txt, img;
    if (E.stade === 'oeuf') { titre = 'L\'œuf de la tribu'; txt = E.dejaChauffe.length + ' / 4 l\'ont réchauffé' + (E.chauffeurs[me()] ? '' : ' · et toi ?'); img = 'vignette-oeuf'; }
    else if (E.parti) { titre = E.nom || 'Le dragon'; txt = 'Il est parti… une lettre vous attend'; img = AGES[E.age].vig; }
    else { const ag = AGES[E.age]; titre = (E.nom || ag.def) + (E.age ? ' · ' + ag.n : ''); const [emo, l] = HUMEUR[E.humeur]; const autres = (E.besoins || []).slice(1).map(x => ({ affame: 'il a faim', besoin: 'il veut sortir', sale: 'il est sale', malade: 'il est malade' })[x]); txt = emo + ' ' + l + (autres.length ? ' · et ' + autres.join(', ') : '') + (['content', 'endormi'].indexOf(E.humeur) < 0 ? ' · il a besoin de vous' : ''); img = ag.vig; }
    el.innerHTML = `<button class="card dg-tile" data-go="dragon"><img src="${DIR}${img}.jpg" alt=""><span><b>${esc(titre)}</b><span>${esc(txt)} →</span></span></button>`;
  }
  function onglet() {
    const b = document.querySelector('[data-tab="dragon"]'); if (!b) return;
    const oeuf = E.stade === 'oeuf';
    b.querySelector('span').textContent = oeuf ? 'Œuf' : 'Dragon';
    b.querySelector('svg').innerHTML = oeuf ? '<path d="M12 3c-4 0-7 6-7 11a7 7 0 0014 0c0-5-3-11-7-11z"/>'
      : '<path d="M5 17c0-5 3-9 7-9s7 4 7 9"/><path d="M8 9L6 4l4 3M16 9l2-5-4 3"/><circle cx="10" cy="13" r=".8"/><circle cx="14" cy="13" r=".8"/><path d="M4 17h16"/>';
  }
  function render() {
    if (!E) return;
    tuile(); onglet();
    const box = $('dragon'); if (!box || S.tab !== 'dragon') return;
    const garde = $('dgLoop');
    const html = E.stade === 'oeuf' ? vueOeuf() : E.parti ? vueParti() : vueBebe();
    if (garde && box.querySelector('.dg-stage video')) {
      // on garde les vidéos en place (pas de saut), on remplace le reste
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      const st = box.querySelector('.dg-stage'), nst = tmp.querySelector('.dg-stage');
      if (st && nst && nst.querySelector('video')) {
        st.querySelectorAll('.dg-mood,.dg-zz,.dg-ov').forEach(x => x.remove());
        nst.querySelectorAll('.dg-mood,.dg-zz,.dg-ov').forEach(x => st.appendChild(x));
        st.className = nst.className;
        [...box.children].forEach(c => { if (c !== st) c.remove(); });
        let avant = true;
        [...tmp.children].forEach(c => { if (c.classList.contains('dg-stage')) { avant = false; return; } if (avant) box.insertBefore(c, st); else box.appendChild(c); });
        setBoucle(boucle());
        return;
      }
    }
    box.innerHTML = html; boucleActuelle = '';
    setBoucle(boucle());
  }
  const pre = () => AGES[(E && E.age) || 0].p;
  const boucle = () => E.stade === 'oeuf' ? 'oeuf' : E.parti ? '' : pre() + E.humeur;

  /* ---------- évolution façon « Quoi ? … évolue ! » (une fois par téléphone et par âge) ---------- */
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let AC = null, evoBusy = false;
  function tone(f, d, t = 0, type = 'square', v = 0.05) {
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.value = f; o.connect(g); g.connect(AC.destination);
      const s = AC.currentTime + t; g.gain.setValueAtTime(v, s); g.gain.exponentialRampToValueAtTime(0.0001, s + d); o.start(s); o.stop(s + d + 0.02);
    } catch (e) {}
  }
  async function taper(el, tx, fin) { el.textContent = ''; for (const ch of tx) { el.textContent += ch; await sleep(28); } if (fin) el.insertAdjacentHTML('beforeend', fin); }
  async function evolution(de, a, apercu) {
    if (evoBusy) return; evoBusy = true; busy = true;
    const nm = E.nom || AGES[a].def, SC = [0.62, 0.85, 1.05];
    const ov = document.createElement('div'); ov.className = 'dg-evo';
    ov.innerHTML = `<div class="rays"></div><div class="zone"><img class="ea" src="${DIR}evo-${AGES[de].k}.webp" alt=""><img class="eb hide" src="${DIR}evo-${AGES[a].k}.webp" alt=""></div><div class="wf"></div><div class="dlg"></div>`;
    document.body.appendChild(ov);
    const A = ov.querySelector('.ea'), B = ov.querySelector('.eb'), D2 = ov.querySelector('.dlg'), W = ov.querySelector('.wf'), Z = ov.querySelector('.zone');
    A.style.setProperty('--s', SC[de]); B.style.setProperty('--s', SC[a]);
    await taper(D2, 'Quoi ?'); tone(660, 0.12); tone(880, 0.18, 0.13); await sleep(900);
    await taper(D2, `Quoi ? ${nm} évolue !`); tone(523, 0.15); tone(659, 0.15, 0.16); tone(784, 0.3, 0.32); await sleep(1300);
    ov.classList.add('on'); A.className = 'ea sil'; D2.textContent = '…'; await sleep(1100);
    let d = 620, n = 0, f = 330;
    while (d > 45) { const nv = n % 2 === 0; A.className = 'ea sil' + (nv ? ' hide' : ''); B.className = 'eb sil' + (nv ? '' : ' hide'); tone(f, 0.06, 0, 'triangle', 0.04); f *= 1.035; await sleep(d); d *= 0.84; n++; }
    for (let i = 0; i < 10; i++) { A.className = 'ea sil' + (i % 2 ? '' : ' hide'); B.className = 'eb sil' + (i % 2 ? ' hide' : ''); await sleep(40); }
    A.className = 'ea hide'; B.className = 'eb sil';
    W.classList.add('go'); tone(1046, 0.5, 0, 'sawtooth', 0.05); vib([60, 40, 120]);
    await sleep(250); B.className = 'eb';
    for (let i = 0; i < 16; i++) { const an = i / 16 * Math.PI * 2, e = document.createElement('span'); e.className = 'st'; e.textContent = i % 3 ? '✨' : '💙'; e.style.setProperty('--x', Math.cos(an) * 160 + 'px'); e.style.setProperty('--y', Math.sin(an) * 160 + 'px'); e.style.animationDelay = (Math.random() * 0.3) + 's'; Z.appendChild(e); }
    [523, 659, 784, 1046].forEach((fr, i) => tone(fr, 0.22, 0.15 * i, 'square', 0.05)); tone(1046, 0.7, 0.65, 'square', 0.05);
    await sleep(700);
    await taper(D2, `Félicitations ! ${nm} est devenu ${AGES[a].n.toLowerCase()} !`, `<div><button class="primary">${apercu ? 'Fermer l\'aperçu' : 'Le découvrir'}</button></div>`);
    await new Promise(r => { D2.querySelector('button').onclick = r; });
    ov.remove(); evoBusy = false; busy = false; boucleActuelle = ''; render();
  }
  async function annoncerPret(a) { // « prêt à évoluer » : une annonce dans le chat (et sa notification), une seule fois
    const cle = 'pret:' + D.o + ':' + a;
    if (annonces[cle]) return; annonces[cle] = 1;
    const msgs = await Sync.all('msg');
    if (msgs.some(m => m.data && m.data.evo === cle)) return;
    const nm = E.nom || 'Le dragon';
    Sync.put('msg', 'msg:' + me() + ':pret' + D.o.replace(/[^a-z0-9]/gi, '') + a, { t: `✨ ${nm} est prêt à devenir ${AGES[a].n.toLowerCase()} ! Réunissez la tribu pour le voir évoluer`, at: Date.now(), sys: 'jeu', evo: cle });
  }
  const annonces = {};
  async function annoncer(a) { // message de la tribu, une seule fois (le premier téléphone qui voit l'évolution)
    const cle = D.o + ':' + a;
    const msgs = await Sync.all('msg');
    if (msgs.some(m => m.data && m.data.evo === cle)) return;
    const nm = E.nom || 'Le dragon';
    Sync.put('msg', 'msg:' + me() + ':evo' + D.o.replace(/[^a-z0-9]/gi, '') + a, { t: `🐉 ${nm} est devenu ${AGES[a].n.toLowerCase()} ! Bravo la tribu 🎉`, at: Date.now(), sys: 'jeu', evo: cle });
  }

  async function refresh() {
    if (!me()) return;
    await load();
    const avant = E && E.stade;
    E = etat(Date.now());
    if (E.stade === 'bebe' && !E.parti) {
      const k = 'dragonAge_' + D.o, vu = S[k] == null ? -1 : S[k];
      if (E.pret) annoncerPret(E.age + 1);
      if (vu < 0 && E.age === 0) { S[k] = 0; save(); }
      else if (E.age > vu && !busy && !evoBusy && document.visibilityState === 'visible') {
        // évolution déclenchée : elle se joue tout de suite, quel que soit l'onglet ouvert
        S[k] = E.age; save();
        if (S.tab !== 'dragon') showTab('dragon');
        render();
        evolution(E.age - 1, E.age);
        return;
      }
    }
    // éclosion vue par ce téléphone : on la joue une fois
    const vuKey = 'dragonEclos_' + D.o;
    if (E.stade === 'bebe' && !S[vuKey] && S.tab === 'dragon' && !busy) {
      S[vuKey] = 1; save(); render();
      jouer('eclosion', () => { if (!sondage) nommer(); });
      return;
    }
    if (avant === 'oeuf' && E.stade === 'bebe' && S.tab !== 'dragon') { /* l'éclosion sera jouée à l'ouverture de l'onglet */ }
    if (!busy) render(); else tuile();
  }

  /* ---------- actions ---------- */
  function soin(a) { Sync.put('soin', 'soin:' + me() + ':' + newId(), { o: D.o, a, t: Date.now() }); vib(10); }
  const CLIP = { manger: () => 'manger', sortir: () => E.humeur === 'besoin' ? 'caca' : 'sortir', laver: () => 'bain', soigner: () => 'soigner', calin: () => 'calin', jouer: () => 'jouer' };
  const MOTS = { manger: 'Miam !', sortir: 'Petit vol au-dessus de la grotte', laver: 'Tout propre !', soigner: 'Soin du jour fait', calin: 'Il adore les câlins', jouer: 'Il s\'est bien amusé' };

  function nommer() {
    openSheet('Il est né ! Quel nom ?', `
      <p class="muted">Propose jusqu'à 4 noms : un sondage s'ouvre dans le chat et toute la tribu vote.</p>
      ${[0, 1, 2, 3].map(i => `<input class="input dg-nom" maxlength="20" placeholder="${['Ex. : Plume', 'Ex. : Azur', 'Ex. : Bleuet', 'Un autre nom…'][i]}">`).join('')}
      <button class="primary" data-act="nomok">Lancer le sondage</button>
      <button class="ghost" data-act="plustard">Plus tard</button>`, e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.act === 'plustard') { closeSheet(); return; }
      if (b.dataset.act === 'nomok') {
        const opts = [...document.querySelectorAll('.dg-nom')].map(i => i.value.trim()).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).slice(0, 4);
        if (opts.length < 2) { toast('Il faut au moins 2 noms pour un sondage'); return; }
        Sync.put('sondage', 'sondage:' + me() + ':' + newId(), { q: 'Comment s\'appelle notre dragon ?', opts, at: Date.now(), dragon: D.o });
        closeSheet(); toast('Sondage lancé dans le chat');
      }
    });
  }
  function confirmer(titre, texte, oui, faire) {
    openSheet(titre, `<p class="muted">${texte}</p><button class="primary" data-act="oui">${oui}</button><button class="ghost" data-act="non">Annuler</button>`, e => {
      const b = e.target.closest('button'); if (!b) return;
      closeSheet(); if (b.dataset.act === 'oui') faire();
    });
  }

  function onClick(e) {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.go === 'dragon') { showTab('dragon'); return; }
    const k = b.dataset.dg; if (!k || busy || !E) return;
    if (k === 'rechauffer') {
      soin('rechauffer');
      const reste = ORDRE.filter(m => m !== me() && E.dejaChauffe.indexOf(m) < 0).length;
      if (!reste) { S['dragonEclos_' + D.o] = 1; save(); toast('Toute la tribu l\'a réchauffé… il éclot !'); jouer('eclosion', () => { if (!sondage) nommer(); }); }
      else { toast(`Merci ${nom(me())}, l'œuf se sent bien au chaud.`); jouer('oeuf-chaud'); }
      return;
    }
    if (k === 'deposer') { soin('deposer'); toast(E.depots + 1 >= 3 ? 'Il revient !' : 'Merci, la gamelle sera vide demain matin…'); return; }
    if (k === 'nommer') { nommer(); return; }
    if (k === 'chat') { showTab('chat'); return; }
    if (k === 'vacances') {
      const vacs = (D.vacs || []).slice(), now = Date.now(), cur = vacs.find(v => !v.f);
      if (cur) cur.f = now; else vacs.push({ d: now });
      Sync.put('dragon', 'dragon:courant', Object.assign({}, D, { vacs })); toast(cur ? 'Fin des vacances' : 'Mode vacances : tout est en pause'); return;
    }
    if (k === 'recommencer') {
      confirmer('Recommencer à l\'œuf ?', 'Le dragon actuel, son nom et le tableau des soigneurs seront effacés pour toute la tribu. Un nouvel œuf apparaîtra dans le nid.', 'Oui, recommencer', () => {
        Sync.put('dragon', 'dragon:courant', { o: newId(), vacs: [] }); toast('Un nouvel œuf est apparu dans le nid…');
      });
      return;
    }
    if (k === 'evoluer') {
      confirmer('Faire évoluer maintenant ?', 'L\'évolution se jouera en même temps sur tous les téléphones où Tribu est ouvert. Montez le son !', '✨ Oui, faire évoluer', () => {
        const a = E.age + 1;
        Sync.put('dragon', 'dragon:courant', Object.assign({}, D, { age: a, evoT: Date.now() }));
        annoncer(a);
      });
      return;
    }
    if (k === 'test-eclore') { Sync.put('dragon', 'dragon:courant', Object.assign({}, D, { eclos: Date.now() - 60e3 })); toast('Test : éclosion forcée'); return; }
    if (k === 'test-jours') { Sync.put('dragon', 'dragon:courant', Object.assign({}, D, { bonus: (+D.bonus || 0) + PALIER })); toast('Test : +30 bons jours'); return; }
    if (k === 'evoapercu') { evolution(Math.max(0, E.age - 1), Math.max(1, E.age), true); return; }
    if (RG[k]) {
      const c = pre() + CLIP[k](); soin(k); toast(MOTS[k]);
      // Besoin de sortir (v0.16.5) : il se soulage, puis on le voit vraiment partir en balade et revenir.
      // Seul le bébé enchaîne les deux clips : pour l'ado et l'adulte, le clip « caca » montre déjà la sortie (v0.17.1).
      if (c === 'caca') jouer(c, () => setTimeout(() => jouer('sortir'), 50)); else jouer(c);
    }
  }
  $('dragon').addEventListener('click', onClick);
  $('todayDragon').addEventListener('click', onClick);

  Sync.on(kinds => { if (kinds.some(k => ['dragon', 'soin', 'sondage', 'vote', 'auth'].indexOf(k) >= 0)) refresh(); });
  document.addEventListener('tribu:tab', e => { if (e.detail === 'dragon') { boucleActuelle = ''; refresh(); } });
  setInterval(() => { if (document.visibilityState === 'visible' && !busy) refresh(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  refresh();
  window.TribuDragon = { etat: () => E };
})();
