'use strict';

/* ---------- View templates ---------- */

/* ---------- Discover view ---------- */

function renderDiscover() {
  const hero = state.wotd && state.wotd.entry ? renderWotdHero(state.wotd, 'h1') : '';
  const featured = state.featured || [];
  const recents = state.recents.slice(0, 4);

  const featuredCards = featured.map((item) => `
    <button class="feature-card" type="button" data-key="${esc(item.key)}">
      <span class="feature-top">
        <span class="feature-word">${esc(item.w)}</span>
        <span class="feature-arrow">${icon('arrow-up-right')}</span>
      </span>
      <span class="feature-pos">${esc(item.pos)}</span>
      <span class="feature-def">${esc(polishDef(item.d))}</span>
    </button>`).join('');

  const recentSection = recents.length ? `
    <section aria-labelledby="recent-title">
      <div class="section-head">
        <div>
          <p class="section-kicker">Pick up where you left off</p>
          <h2 class="section-title" id="recent-title">Recently viewed</h2>
        </div>
        <button class="text-btn" type="button" data-route="recent"><span>View all</span>${icon('arrow-right')}</button>
      </div>
      <div class="mini-grid">
        ${recents.map((item) => `
          <button class="mini-card" type="button" data-key="${esc(item.key)}">
            <span class="mini-word">${esc(item.w)}</span>
            <span class="mini-pos">${esc(item.pos)}</span>
            <span class="mini-def">${esc(polishDef(item.d))}</span>
          </button>`).join('')}
      </div>
    </section>` : '';

  return `
    <div class="view-inner">
      ${hero}
      <section aria-labelledby="featured-title">
        <div class="section-head">
          <div>
            <p class="section-kicker">A place to begin</p>
            <h2 class="section-title" id="featured-title">Words worth a look</h2>
          </div>
          <button class="text-btn" type="button" data-route="browse"><span>Browse all words</span>${icon('arrow-right')}</button>
        </div>
        <div class="feature-grid">${featuredCards}</div>
      </section>
      ${recentSection}
      <div class="shortcut-hint" aria-label="Keyboard shortcuts">
        <span><kbd>Ctrl</kbd><kbd>K</kbd> Search from anywhere</span>
        <span><kbd>Enter</kbd> Open a word</span>
        <span><kbd>Esc</kbd> Close suggestions</span>
      </div>
    </div>`;
}

function renderWotdHero(wotd, headingTag = 'h1') {
  if (!wotd || !wotd.entry) return '';
  const entry = wotd.entry;
  const info = primarySense(entry);
  const sense = info.sense || { def: '' };
  const pron = entry.prons && entry.prons[0] ? `<span>${esc(entry.prons[0])}</span>` : '';
  const example = sense.ex && sense.ex[0] ? `<p class="hero-ex">“${esc(polishExample(sense.ex[0]))}”</p>` : '';
  const tag = headingTag === 'h2' ? 'h2' : 'h1';

  return `
    <section class="wotd-hero" aria-label="Word of the Day">
      <div class="wotd-copy">
        <div class="hero-eyebrow">
          ${icon('sun')}<span>Word of the Day</span>
          <span aria-hidden="true">·</span>
          <span>${esc(formatDateLong(wotd.date))}</span>
        </div>
        <${tag} class="hero-word">${esc(entry.w)}</${tag}>
        <div class="hero-pron-row">
          ${pron}
          <span class="hero-pos">${esc(info.pos)}</span>
        </div>
        <p class="hero-def">${esc(polishDef(sense.def))}</p>
        ${example}
        <div class="hero-actions">
          <button class="btn-light" type="button" data-key="${esc(wotd.key)}">
            <span>Explore ${esc(entry.w)}</span>${icon('arrow-right')}
          </button>
          <button class="btn-ghost-light" type="button" data-action="speak" data-word="${esc(entry.w)}">
            ${icon('volume')}<span>Hear it</span>
          </button>
        </div>
      </div>
      <div class="hero-art" aria-hidden="true">
        <span class="hero-aa">Aa</span>
        <span class="hero-spark">${icon('sparkle')}</span>
        <span class="hero-spark hero-spark--small">${icon('sparkle')}</span>
      </div>
    </section>`;
}

function renderWeekGrid(week) {
  if (!week || week.loading) return '<p class="section-note">Gathering recent words…</p>';
  if (week.error) return '<p class="section-note">Previous words could not be loaded right now. Try again in a moment.</p>';
  if (!week.items || !week.items.length) return '<p class="section-note">More words are on the way.</p>';

  return `<div class="week-grid">${week.items.map((item) => {
    const info = primarySense(item.entry);
    const sense = info.sense || { def: '' };
    return `
      <button class="week-card" type="button" data-key="${esc(item.key)}">
        <span class="week-date">${esc(formatDateCompact(item.date))}</span>
        <span class="week-word">${esc(item.entry.w)}</span>
        <span class="week-def">${esc(polishDef(sense.def))}</span>
      </button>`;
  }).join('')}</div>`;
}

function renderWotdView() {
  const hero = state.wotd && state.wotd.entry
    ? renderWotdHero(state.wotd, 'h2')
    : '<p class="section-note">Today’s word is not available right now.</p>';
  return `
    <div class="view-inner">
      <div class="page-head">
        <p class="eyebrow">${icon('sun')} A new word, every day</p>
        <h1 class="page-title">Word of the Day</h1>
        <p class="page-sub">One word to carry with you today. A fresh choice is picked for every date, even when you are offline.</p>
      </div>
      ${hero}
      <section aria-labelledby="recent-days-title">
        <div class="section-head">
          <div>
            <p class="section-kicker">Keep exploring</p>
            <h2 class="section-title" id="recent-days-title">The last six days</h2>
          </div>
        </div>
        <div id="week-container">${renderWeekGrid(state.wotdWeek)}</div>
      </section>
    </div>`;
}

/* ---------- Entry view ---------- */

function renderSaveButton(key) {
  const saved = isFavorite(key);
  return `<button class="save-btn${saved ? ' is-saved' : ''}" type="button" data-action="favorite" aria-pressed="${saved}">${icon('bookmark')}<span>${saved ? 'Saved' : 'Save word'}</span></button>`;
}

function renderSense(sense, number) {
  const examples = Array.isArray(sense.ex) ? sense.ex : [];
  const synonyms = Array.isArray(sense.syn) ? sense.syn : [];
  const antonyms = Array.isArray(sense.ant) ? sense.ant : [];
  const examplesHtml = examples.length
    ? `<div class="examples">${examples.map((ex) => `<p class="example">“${esc(polishExample(ex))}”</p>`).join('')}</div>`
    : '';
  const rows = [];
  if (synonyms.length) {
    rows.push(`<div class="tag-row"><span class="tag-label">Synonyms</span>${synonyms.map((word) => `<button class="chip" type="button" data-word="${esc(word)}">${esc(word)}</button>`).join('')}</div>`);
  }
  if (antonyms.length) {
    rows.push(`<div class="tag-row"><span class="tag-label">Antonyms</span>${antonyms.map((word) => `<button class="chip chip--ant" type="button" data-word="${esc(word)}">${esc(word)}</button>`).join('')}</div>`);
  }
  const tagsHtml = rows.length ? `<div class="sense-tags">${rows.join('')}</div>` : '';

  return `
    <li class="sense">
      <span class="sense-num" aria-hidden="true">${number}</span>
      <div class="sense-body">
        <p class="definition">${esc(polishDef(sense.def))}</p>
        ${examplesHtml}
        ${tagsHtml}
      </div>
    </li>`;
}

function renderGroup(group) {
  const expanded = state.expandedGroups.has(group.pos);
  const visible = expanded ? group.senses : group.senses.slice(0, SENSE_PREVIEW_LIMIT);
  const sensesHtml = visible.map((sense, i) => renderSense(sense, i + 1)).join('');
  const canToggle = group.senses.length > SENSE_PREVIEW_LIMIT;
  const toggle = canToggle
    ? `<button class="show-more${expanded ? ' is-expanded' : ''}" type="button" data-action="toggle-group" data-pos="${esc(group.pos)}" aria-expanded="${expanded}">${icon('chevron-down')}<span>${expanded ? 'Show fewer meanings' : `Show all ${plural(group.senses.length, 'meaning')}`}</span></button>`
    : '';
  return `
    <section class="pos-group" aria-label="${esc(group.pos)} meanings">
      <div class="pos-head">
        <h2 class="pos-name">${esc(group.pos)}</h2>
        <span class="pos-rule" aria-hidden="true"></span>
        <span class="pos-count">${plural(group.senses.length, 'meaning')}</span>
      </div>
      <ol class="senses">${sensesHtml}</ol>
      ${toggle}
    </section>`;
}

function renderRelationChip(word, relKey, variant) {
  if (variant === 'panel') {
    return `<button class="rel-chip rel-chip--${relKey}" type="button" data-word="${esc(word)}"><span>${esc(word)}</span>${icon('arrow-up-right')}</button>`;
  }
  return `<button class="chip" type="button" data-word="${esc(word)}">${esc(word)}</button>`;
}

function renderRelationMore(relId, total, limit, expanded) {
  if (total <= limit) return '';
  return `<button class="show-more${expanded ? ' is-expanded' : ''}" type="button" data-action="toggle-rel" data-rel="${esc(relId)}" aria-expanded="${expanded}">${icon('chevron-down')}<span>${expanded ? 'Show fewer' : `Show all ${total}`}</span></button>`;
}

function renderRail(entry, key, total) {
  const stats = [];
  if (entry.syl) {
    stats.push(`<div class="rail-stat"><strong>${entry.syl}</strong><span>${entry.syl === 1 ? 'syllable' : 'syllables'}</span></div>`);
  }
  stats.push(`<div class="rail-stat"><strong>${num(total)}</strong><span>${total === 1 ? 'meaning' : 'meanings'}</span></div>`);
  stats.push(`<div class="rail-stat"><strong>${entry.groups.length}</strong><span>${entry.groups.length === 1 ? 'part of speech' : 'parts of speech'}</span></div>`);

  const about = `
    <section class="rail-card rail-card--about" aria-label="Word at a glance">
      <h3 class="rail-title">At a glance</h3>
      <div class="rail-stats">${stats.join('')}</div>
      <div class="rail-actions">
        <button class="rail-btn" type="button" data-action="copy-definition">${icon('copy')}<span>Copy definition</span></button>
        <button class="rail-btn" type="button" data-action="random">${icon('shuffle')}<span>Surprise me</span></button>
      </div>
    </section>`;

  const rel = entry.rel || {};
  // Synonyms and antonyms lead the entry in their own panel; the rail keeps
  // the wider word web so the same chips are not shown twice.
  const sections = REL_LABELS.map(([relKey, label]) => {
    const list = Array.isArray(rel[relKey]) ? rel[relKey] : [];
    if (!list.length) return '';
    const limit = REL_PREVIEW_LIMITS[relKey] || 8;
    const expanded = state.expandedRels.has(relKey);
    const shown = expanded ? list : list.slice(0, limit);
    const chips = shown.map((word) => renderRelationChip(word, relKey, 'rail')).join('');
    const more = renderRelationMore(relKey, list.length, limit, expanded);
    return `
      <div class="rail-section">
        <p class="rail-label">${esc(label)}<span>${list.length}</span></p>
        <div class="chip-list">${chips}</div>
        ${more}
      </div>`;
  }).join('');

  const web = sections ? `
    <section class="rail-card" aria-label="More related words">
      <h3 class="rail-title">${icon('sparkle')}Explore further</h3>
      ${sections}
    </section>` : '';

  return `${about}${web}${renderOnlineRail(entry, key)}`;
}

function renderWordRelations(entry) {
  const rel = entry.rel || {};
  const syn = Array.isArray(rel.syn) ? rel.syn : [];
  const ant = Array.isArray(rel.ant) ? rel.ant : [];
  if (!syn.length && !ant.length) return '';

  const column = (kind, label, list) => {
    if (!list.length) return '';
    const limit = REL_PANEL_LIMITS[kind] || 10;
    const relId = `panel-${kind}`;
    const expanded = state.expandedRels.has(relId);
    const shown = expanded ? list : list.slice(0, limit);
    const chips = shown.map((word) => renderRelationChip(word, kind, 'panel')).join('');
    const more = renderRelationMore(relId, list.length, limit, expanded);
    return `
      <div class="relations-col relations-col--${kind}">
        <p class="relations-label">${icon(kind === 'syn' ? 'sparkle' : 'opposite')}<span>${label}</span><strong>${list.length}</strong></p>
        <div class="relations-chips">${chips}</div>
        ${more}
      </div>`;
  };

  const synHtml = column('syn', 'Synonyms', syn);
  const antHtml = column('ant', 'Antonyms', ant);
  return `
    <section class="word-relations" aria-labelledby="relations-title">
      <div class="relations-head">
        <div>
          <p class="relations-kicker">${icon('sparkle')} Word web</p>
          <h2 class="relations-title" id="relations-title">Synonyms &amp; antonyms</h2>
        </div>
        <p class="relations-hint">Tap a word to open its entry.</p>
      </div>
      <div class="relations-grid${synHtml && antHtml ? '' : ' is-single'}">${synHtml}${antHtml}</div>
    </section>`;
}

function renderEntry() {
  const current = state.current;
  if (!current) return renderDiscover();
  const { entry, key } = current;
  const total = totalSenses(entry);
  const isWotd = Boolean(state.wotd && state.wotd.key === key);

  const posParts = entry.groups.map((group) => `<span>${esc(group.pos)}</span>`).join('<span class="kicker-dot" aria-hidden="true"></span>');
  const kicker = `<div class="entry-kicker">${posParts}${isWotd ? `<span class="kicker-dot" aria-hidden="true"></span><span class="kicker-badge">${icon('sun')}Word of the Day</span>` : ''}</div>`;

  const prons = Array.isArray(entry.prons) ? entry.prons : [];
  const pronParts = [];
  if (prons.length) pronParts.push(`<span class="entry-ipa">${esc(prons.join(' · '))}</span>`);
  if (entry.syl) pronParts.push(`<span class="entry-syl">${entry.syl} ${entry.syl === 1 ? 'syllable' : 'syllables'}</span>`);
  pronParts.push(`<button class="say-btn" type="button" data-action="speak" data-word="${esc(entry.w)}" aria-label="Hear how to say ${esc(entry.w)}">${icon('volume')}<span>Say it</span></button>`);
  const pronRow = `<div class="entry-pron-row">${pronParts.join('')}</div>`;

  const formQuery = esc(String(current.query || '').trim());
  const formBase = current.formMerged ? current.baseWord : entry.w;
  const inflection = current.baseWord && (!current.exact || current.formMerged)
    ? `<div class="inflection-note">${icon('info')}<span>“<strong>${formQuery}</strong>” is a form of <strong>${esc(formBase)}</strong>. ${current.formMerged ? 'Showing the verb senses first, then the other meanings.' : 'Showing the base entry below.'}</span></div>`
    : '';

  const groupsHtml = entry.groups.map((group) => renderGroup(group)).join('');
  const source = `
    <div class="entry-source">
      ${icon('info')}
      <span>Definitions from WordNet 3.1, Webster’s 1913, Open English WordNet, English Wiktionary, and curated Lexicon additions, thesaurus, slang, and abbreviations. Pronunciations from the CMU Pronouncing Dictionary. Everything works offline.</span>
    </div>`;
  const wordClass = entry.w.length > 40 ? ' is-xlong' : entry.w.length > 18 ? ' is-long' : '';

  return `
    <article class="entry">
      <header class="entry-head">
        <div class="entry-head-main">
          ${kicker}
          <h1 class="entry-word${wordClass}">${esc(entry.w)}</h1>
          ${pronRow}
        </div>
        ${renderSaveButton(key)}
      </header>
      <div class="entry-layout">
        <div class="entry-main">
          ${inflection}
          ${renderWordRelations(entry)}
          ${groupsHtml}
          ${source}
        </div>
        <aside class="entry-rail" aria-label="Word details">
          ${renderRail(entry, key, total)}
        </aside>
      </div>
      ${renderOnlineSection(entry, key)}
    </article>`;
}

/* ---------- Search results view ---------- */

function renderResults() {
  const s = state.searchState;
  if (!s) return renderDiscover();
  const rawQuery = String(s.query || '').trim();

  if (s.total === 0) {
    const suggestions = Array.isArray(s.suggestions) ? s.suggestions : [];
    const chips = suggestions.length
      ? `<div class="suggestion-block">
          <p class="suggestion-block-label">Did you mean</p>
          <div class="suggestion-chips">${suggestions.map((item) => `<button class="chip" type="button" data-key="${esc(item.key)}">${esc(item.w)}</button>`).join('')}</div>
        </div>`
      : '';
    const emptyHint = suggestions.length
      ? 'Check the spelling, try one of these instead, or look it up online.'
      : 'Check the spelling, look it up online, or browse by letter below.';
    return `
      <div class="view-inner">
        <div class="empty-state">
          <div class="empty-icon empty-icon--warm">${icon('search-big')}</div>
          <h1 class="empty-title">No words found</h1>
          <p class="empty-text">We couldn’t find <strong>“${esc(rawQuery)}”</strong>. ${emptyHint}</p>
          ${chips}
          <div class="empty-actions">
            <button class="btn-primary" type="button" data-action="lookup-online" data-query="${esc(rawQuery)}">${icon('globe')}<span>Look up online</span></button>
            <button class="btn-secondary" type="button" data-route="browse">${icon('grid')}<span>Browse A–Z</span></button>
            <button class="btn-secondary" type="button" data-action="random">${icon('shuffle')}<span>Surprise me</span></button>
          </div>
          <p class="empty-online-note">Sends “${esc(rawQuery)}” to the free Open Dictionary API and Datamuse. Online definitions are not saved offline.</p>
        </div>
      </div>`;
  }

  const prefix = s.normalized || rawQuery.toLowerCase();
  const countText = s.total === 1
    ? `1 word starts with “${esc(prefix)}”`
    : `${num(s.total)} words start with “${esc(prefix)}”`;
  const suggestions = Array.isArray(s.suggestions) ? s.suggestions : [];
  const didYouMean = suggestions.length
    ? `<div class="suggestion-block suggestion-block--results">
        <p class="suggestion-block-label">Did you mean</p>
        <div class="suggestion-chips">${suggestions.map((item) => `<button class="chip" type="button" data-key="${esc(item.key)}">${esc(item.w)}</button>`).join('')}</div>
      </div>`
    : '';
  const rows = s.items.map((item) => `
    <button class="result-row${item.w.length > 26 ? ' is-long' : ''}" type="button" data-key="${esc(item.key)}">
      <span>
        <span class="result-word">${esc(item.w)}</span>
        <span class="result-pos">${esc(item.pos)}</span>
      </span>
      <span class="result-def">${esc(polishDef(item.d))}</span>
      <span class="result-arrow">${icon('arrow-right')}</span>
    </button>`).join('');

  const more = s.items.length < s.total
    ? `<div class="load-more-wrap"><button class="load-more-btn" type="button" data-action="load-more-search">${icon('chevron-down')}<span>Show more words (${num(s.total - s.items.length)} left)</span></button></div>`
    : '';

  return `
    <div class="view-inner">
      <div class="results-head">
        <div>
          <p class="eyebrow">${icon('search')} Dictionary search</p>
          <h1 class="page-title">Results for <span class="query-mark">“${esc(rawQuery)}”</span></h1>
          <p class="results-count">${countText}</p>
        </div>
      </div>
      ${didYouMean}
      <div class="results-list">${rows}</div>
      ${more}
    </div>`;
}

/* ---------- Library views ---------- */

function renderLibraryCard(item, isRecent) {
  const action = isRecent ? 'remove-recent' : 'remove-favorite';
  const label = isRecent ? 'recently viewed' : 'saved words';
  const meta = isRecent ? `Viewed ${timeAgo(item.at)}` : `Saved ${timeAgo(item.at)}`;
  return `
    <article class="library-card">
      <button class="library-open" type="button" data-key="${esc(item.key)}">
        <span class="library-top">
          <span class="library-word">${esc(item.w)}</span>
          <span class="library-pos">${esc(item.pos)}</span>
        </span>
        <span class="library-def">${esc(polishDef(item.d))}</span>
        <span class="library-meta">${icon(isRecent ? 'clock' : 'bookmark')}<span>${esc(meta)}</span></span>
      </button>
      <button class="library-remove" type="button" data-action="${action}" data-key="${esc(item.key)}" aria-label="Remove ${esc(item.w)} from ${label}" title="Remove">
        ${icon('x')}
      </button>
    </article>`;
}

function renderSaved() {
  const items = state.favorites;
  if (!items.length) {
    return `
      <div class="view-inner">
        <div class="empty-state">
          <div class="empty-icon">${icon('bookmark')}</div>
          <h1 class="empty-title">Your collection starts here</h1>
          <p class="empty-text">Save words you want to remember. Your list stays on this computer and is always available offline.</p>
          <div class="empty-actions">
            <button class="btn-primary" type="button" data-action="focus-search">${icon('search')}<span>Find a word</span></button>
            <button class="btn-secondary" type="button" data-action="random">${icon('shuffle')}<span>Surprise me</span></button>
          </div>
        </div>
      </div>`;
  }
  return `
    <div class="view-inner">
      <div class="library-head">
        <div>
          <p class="eyebrow">${icon('bookmark')} Your library</p>
          <h1 class="page-title">Saved words</h1>
          <p class="page-sub">${plural(items.length, 'word')} saved on this computer. Choose a word to revisit its entry.</p>
        </div>
      </div>
      <div class="library-list">${items.map((item) => renderLibraryCard(item, false)).join('')}</div>
    </div>`;
}

function renderRecent() {
  const items = state.recents;
  if (!items.length) {
    return `
      <div class="view-inner">
        <div class="empty-state">
          <div class="empty-icon">${icon('clock')}</div>
          <h1 class="empty-title">No recent words yet</h1>
          <p class="empty-text">Words you look up will appear here, so you can find your way back to them quickly.</p>
          <div class="empty-actions">
            <button class="btn-primary" type="button" data-action="focus-search">${icon('search')}<span>Find a word</span></button>
            <button class="btn-secondary" type="button" data-action="random">${icon('shuffle')}<span>Surprise me</span></button>
          </div>
        </div>
      </div>`;
  }
  const clearLabel = state.clearConfirm ? 'Click again to clear' : 'Clear history';
  return `
    <div class="view-inner">
      <div class="library-head">
        <div>
          <p class="eyebrow">${icon('clock')} Your library</p>
          <h1 class="page-title">Recently viewed</h1>
          <p class="page-sub">Your latest ${plural(items.length, 'word')}, kept on this computer for easy return visits.</p>
        </div>
        <button class="subtle-btn${state.clearConfirm ? ' is-confirming' : ''}" type="button" data-action="clear-recents">${icon('trash')}<span>${clearLabel}</span></button>
      </div>
      <div class="library-list">${items.map((item) => renderLibraryCard(item, true)).join('')}</div>
    </div>`;
}

/* ---------- Browse view ---------- */

function renderBrowse() {
  const b = state.browse;
  const letter = b.letter || 'a';
  const head = `
    <div class="page-head">
      <p class="eyebrow">${icon('grid')} Explore the dictionary</p>
      <h1 class="page-title">Browse A–Z</h1>
      <p class="page-sub">${num(state.meta ? state.meta.wordCount : 0)} words, from everyday essentials to rare finds. Pick a letter to wander through English.</p>
    </div>`;

  const alpha = `<div class="alpha-bar" role="group" aria-label="Filter words by first letter">${ALPHABET.map((l) => `<button class="alpha-btn${l === letter ? ' is-active' : ''}" type="button" data-letter="${l}" aria-pressed="${l === letter}" aria-label="Words that start with ${l.toUpperCase()}">${l.toUpperCase()}</button>`).join('')}</div>`;

  const heading = `<div class="browse-head"><h2 class="browse-letter-title">Words that start with “${letter.toUpperCase()}”</h2><span class="browse-count">${plural(b.total || 0, 'word')}</span></div>`;

  let body;
  if (b.error) {
    body = `${heading}<p class="section-note">Words for this letter could not be loaded. Choose a letter to try again.</p>`;
  } else if ((b.loading || !b.loaded) && !b.items.length) {
    body = `${heading}<div class="browse-skeleton" aria-label="Loading words">${Array.from({ length: 8 }, () => '<div class="skeleton-row"></div>').join('')}</div>`;
  } else if (!b.items.length) {
    body = `${heading}<p class="section-note">No words found for this letter yet.</p>`;
  } else {
    const rows = b.items.map((item) => `
      <button class="browse-row" type="button" data-key="${esc(item.key)}">
        <span class="browse-word">${esc(item.w)}</span>
        <span class="browse-pos">${esc(item.pos)}</span>
        <span class="browse-def">${esc(polishDef(item.d))}</span>
      </button>`).join('');
    const footer = b.items.length < b.total
      ? `<div class="load-more-wrap"><button class="load-more-btn" type="button" data-action="load-more-browse">${icon('chevron-down')}<span>Show more words (${num(b.total - b.items.length)} left)</span></button></div>`
      : `<p class="browse-end">You reached the end of the ${letter.toUpperCase()} list.</p>`;
    body = `${heading}<div class="browse-list">${rows}</div>${footer}`;
  }

  return `<div class="view-inner">${head}${alpha}${body}</div>`;
}

/* ---------- Slang and abbreviations view ---------- */

function renderSlang() {
  const s = state.slang;
  const filter = s.filter || 'all';
  const total = s.total || (state.meta && state.meta.slangCount) || 0;
  const head = `
    <div class="page-head">
      <p class="eyebrow">${icon('sparkle')} Modern English</p>
      <h1 class="page-title">Slang &amp; abbreviations</h1>
      <p class="page-sub">Everyday texting shortcuts and modern slang, from “idk” to “ayo”. ${num(total)} entries, all available offline.</p>
    </div>`;

  const filters = [['all', 'All'], ['abbreviation', 'Abbreviations'], ['slang', 'Slang']];
  const tabs = `<div class="filter-bar" role="group" aria-label="Filter slang and abbreviations">${filters.map(([value, label]) => {
    const active = filter === value;
    return `<button class="filter-btn${active ? ' is-active' : ''}" type="button" data-slang-filter="${value}" aria-pressed="${active}">${label}</button>`;
  }).join('')}</div>`;

  const items = (s.items || []).filter((item) => filter === 'all' || item.kind === filter);
  const filterName = filter === 'abbreviation' ? 'Abbreviations' : filter === 'slang' ? 'Slang' : 'All entries';
  const heading = `<div class="browse-head"><h2 class="browse-letter-title">${filterName}</h2><span class="browse-count">${plural(items.length, 'entry', 'entries')}</span></div>`;

  let body;
  if (s.error) {
    body = `${heading}<p class="section-note">Slang and abbreviations could not be loaded. Choose the section again to try again.</p>`;
  } else if ((s.loading || !s.loaded) && !s.items.length) {
    body = `${heading}<div class="browse-skeleton" aria-label="Loading slang and abbreviations">${Array.from({ length: 8 }, () => '<div class="skeleton-row"></div>').join('')}</div>`;
  } else if (!items.length) {
    body = `${heading}<p class="section-note">No entries in this group yet.</p>`;
  } else {
    const rows = items.map((item) => `
      <button class="browse-row" type="button" data-key="${esc(item.key)}">
        <span class="browse-word">${esc(item.w)}</span>
        <span class="browse-pos">${esc(item.kind === 'abbreviation' ? 'abbreviation' : 'slang')}</span>
        <span class="browse-def">${esc(polishDef(item.d))}</span>
      </button>`).join('');
    body = `${heading}<div class="browse-list">${rows}</div>`;
  }

  return `<div class="view-inner">${head}${tabs}${body}</div>`;
}

