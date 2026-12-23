// State Management
let currentSectionId = 1;
let currentChapterNum = '1';
let currentFontSize = 20; // Default px
let activeTheme = 'parchment'; // 'parchment' | 'lamp' | 'stone'
let parsedChapters = []; // Parsed list of chapters for current section
let currentSpeakingElement = null;
let currentSpeakingText = '';
let speechSynth = window.speechSynthesis || null;
let speechAvailable = 'speechSynthesis' in window;
let speechRate = 0.9; // Synced with speed-slider value="0.9" step="0.05"
let selectedVoiceURI = '';
let searchMarks = [];
let activeMatchIndex = -1;

const ROMAN_SCROLLS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

const THEME_CONFIG = {
  parchment: {
    label: 'Aged Parchment',
    nextLabel: 'Oil Lamp (Night)',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M10 8h5"/><path d="M10 12h5"/></svg>`
  },
  lamp: {
    label: 'Oil Lamp (Night)',
    nextLabel: 'Limestone Tablet',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2c1.5 2.5 3.5 4.2 3.5 6.8a3.5 3.5 0 1 1-7 0C8.5 6.2 10.5 4.5 12 2z"/><path d="M5 15h14l-2 5H7l-2-5z"/><path d="M19 15c1.5 0 2.5-1 2.5-2.2"/></svg>`
  },
  stone: {
    label: 'Limestone Tablet',
    nextLabel: 'Aged Parchment',
    icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12"/></svg>`
  }
};

const VERSE_SPEAKER_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`;

// Safe localStorage helpers (prevents crashes in restricted/private contexts)
function safeGetItem(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage quota or sandbox errors
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toRomanScroll(num) {
  return ROMAN_SCROLLS[num - 1] || String(num);
}

// Generalized parser for any section markdown
function parseSectionMarkdown(rawText) {
  const lines = rawText.split(/\r?\n/);
  const chapters = [];
  let currentChapter = null;
  let currentPartBanner = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Check for Part headers / Group headings
    if (line.startsWith('PART ONE:') || line.startsWith('PART TWO:') || line.startsWith('PART THREE:')) {
      let range = '';
      if (lines[i + 1] && lines[i + 1].trim().startsWith('Chapters')) {
        range = lines[i + 1].trim();
        i++; // Consume the range line so it never leaks into a chapter
      }
      currentPartBanner = {
        title: line,
        range
      };
      continue;
    }

    if (line.startsWith('Chapters 7-10 - The Fall and The Judgment')) {
      currentPartBanner = {
        title: 'PART TWO: THE FALL AND THE JUDGMENT',
        range: 'Chapters 7–16'
      };
      continue;
    }

    // Check for Chapter header:
    // e.g. "Chapter 37, XXXVII"
    // e.g. "Chapter 91-a, XCI-a"
    // e.g. "Chapter 91-b, XCI-b (Relocated as per manuscripts)"
    // e.g. "Chapter 38, XXXVIII - The First Parable"
    const chapMatch = line.match(
      /^Chapter\s+(\d+(?:-[a-z]+)?)(?:,\s*([IVXLCDM]+(?:-[a-z]+)?))?(?:\s+(?:[-–—]\s*(.+)|\((.+)\)))?$/i
    );
    if (chapMatch) {
      const num = chapMatch[1];
      const roman = chapMatch[2] || '';
      const subtitle = (chapMatch[3] || chapMatch[4] || '').trim();

      currentChapter = {
        number: num,
        roman,
        subtitle,
        partBanner: currentPartBanner,
        verses: []
      };
      chapters.push(currentChapter);
      currentPartBanner = null; // Reset once consumed
      continue;
    }

    // Check for Verses e.g. "1. The second vision..." or grouped verses "4-5. And first..."
    const verseMatch = line.match(/^(\d+(?:-\d+)?)\.\s+(.+)$/);
    if (verseMatch && currentChapter) {
      currentChapter.verses.push({
        num: verseMatch[1],
        text: verseMatch[2]
      });
      continue;
    }

    // Continuations of multi-line verse text
    if (currentChapter && currentChapter.verses.length > 0) {
      const lastVerse = currentChapter.verses[currentChapter.verses.length - 1];
      lastVerse.text += ' ' + line;
    }
  }

  return chapters;
}

// Render Section Sidebar List (semantic buttons for full keyboard accessibility)
function renderSectionsSidebar() {
  const container = document.getElementById('sections-accordion');
  if (!container) return;
  container.innerHTML = '';

  ENOCH_SECTIONS.forEach(sec => {
    const isActive = sec.id === currentSectionId;
    const isPlanned = sec.status === 'planned';
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `section-item ${isActive ? 'active' : ''} ${isPlanned ? 'disabled' : ''}`;
    item.disabled = isPlanned;
    if (isActive) {
      item.setAttribute('aria-current', 'true');
    }

    item.innerHTML = `
      <span class="sec-title">Scroll ${toRomanScroll(sec.id)} · ${escapeHtml(sec.title)}</span>
      <span class="sec-desc">${escapeHtml(sec.range)}${isPlanned ? ' · (Sealed)' : ''}</span>
    `;

    if (sec.status === 'available') {
      item.addEventListener('click', () => {
        selectSection(sec.id);
        if (window.innerWidth <= 900) {
          closeSidebar();
        }
      });
    } else {
      item.title = 'This scroll is in progress and will be unsealed once translated.';
    }

    container.appendChild(item);
  });
}

// Render Quick Chapter Grid in Sidebar
function renderChapterChips() {
  const grid = document.getElementById('chapter-chips-grid');
  const label = document.getElementById('current-section-chips-label');
  if (label) {
    label.textContent = `SCROLL ${toRomanScroll(currentSectionId)} · CHAPTERS`;
  }
  if (!grid) return;
  grid.innerHTML = '';

  parsedChapters.forEach(chap => {
    const chip = document.createElement('button');
    chip.type = 'button';
    const isActive = String(chap.number) === String(currentChapterNum);
    chip.className = `chip-btn ${isActive ? 'active' : ''}`;
    chip.dataset.chapter = String(chap.number);
    chip.textContent = chap.number;
    chip.title = `Chapter ${chap.number}${chap.roman ? ' [' + chap.roman + ']' : ''}${chap.subtitle ? ' — ' + chap.subtitle : ''}`;
    chip.addEventListener('click', () => {
      goToChapter(chap.number);
      if (window.innerWidth <= 900) {
        closeSidebar();
      }
    });
    grid.appendChild(chip);
  });
}

// Format verse text with safe escaping, search highlights, and illuminated drop cap
function formatVerseHtml(rawText, searchFilter, isOpeningVerse) {
  const trimmedSearch = searchFilter ? searchFilter.trim() : '';

  if (trimmedSearch) {
    const safeText = escapeHtml(rawText);
    const regex = new RegExp(`(${escapeRegExp(escapeHtml(trimmedSearch))})`, 'gi');
    return safeText.replace(regex, '<mark>$1</mark>');
  }

  // Add rubricated illuminated drop cap to the opening letter of verse 1
  if (isOpeningVerse && /^[A-Za-z]/.test(rawText)) {
    const firstChar = escapeHtml(rawText.charAt(0));
    const restText = escapeHtml(rawText.slice(1));
    return `<span class="drop-cap">${firstChar}</span>${restText}`;
  }

  return escapeHtml(rawText);
}

// Render the Content
function renderCurrentContent(searchFilter = '') {
  const container = document.getElementById('book-text-area');
  if (!container) return;

  container.innerHTML = '';
  searchMarks = [];
  activeMatchIndex = -1;

  parsedChapters.forEach(chap => {
    const chapBlock = document.createElement('section');
    chapBlock.className = 'chapter-block';
    chapBlock.id = `chapter-${chap.number}`;

    let html = '';

    if (chap.partBanner) {
      html += `
        <div class="part-header-banner">
          <div class="part-title">${escapeHtml(chap.partBanner.title)}</div>
          ${chap.partBanner.range ? `<div class="part-range">${escapeHtml(chap.partBanner.range)}</div>` : ''}
        </div>
      `;
    }

    html += `
      <div class="chapter-header">
        <div class="chapter-kicker">❖ CAPUT ${escapeHtml(chap.roman || chap.number)} ❖</div>
        <h3 class="chapter-title">Chapter ${escapeHtml(chap.number)}${chap.roman ? `<span class="chapter-roman">[${escapeHtml(chap.roman)}]</span>` : ''}</h3>
        ${chap.subtitle ? `<div class="chapter-subtitle">${escapeHtml(chap.subtitle)}</div>` : ''}
      </div>
      <div class="verses-container"></div>
    `;

    chapBlock.innerHTML = html;
    const versesContainer = chapBlock.querySelector('.verses-container');

    chap.verses.forEach((v, idx) => {
      const isOpening = idx === 0 && !searchFilter;
      const verseHtml = formatVerseHtml(v.text, searchFilter, isOpening);

      const verseItem = document.createElement('div');
      verseItem.className = `verse-item${isOpening ? ' opening-verse' : ''}`;
      verseItem.id = `c${chap.number}-v${v.num}`;
      verseItem.tabIndex = 0;
      verseItem.setAttribute('role', 'button');
      verseItem.setAttribute('aria-pressed', 'false');
      verseItem.title = `Listen to Chapter ${chap.number}, Verse ${v.num}`;

      verseItem.innerHTML = `
        <span class="verse-num">
          <span class="verse-speak-icon">${VERSE_SPEAKER_SVG}</span>
          ${escapeHtml(v.num)}
        </span>
        <span class="verse-text">${verseHtml}</span>
      `;

      const activateVerse = () => {
        const selection = window.getSelection();
        if (selection && selection.toString().trim().length > 0) return;
        speakVerse(v.text, verseItem);
      };

      verseItem.addEventListener('click', activateVerse);
      verseItem.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          speakVerse(v.text, verseItem);
        }
      });

      versesContainer.appendChild(verseItem);
    });

    container.appendChild(chapBlock);
  });

  if (searchFilter && searchFilter.trim() !== '') {
    searchMarks = Array.from(container.querySelectorAll('mark'));
  }

  updateStatusDisplay();
}

// Text-to-Speech Engine (Oral Recitation)
function populateVoiceList() {
  if (!speechAvailable) return;
  const select = document.getElementById('voice-select');
  if (!select) return;

  const voices = speechSynth.getVoices();
  const englishVoices = voices.filter(v => v.lang.startsWith('en'));
  const listToRender = englishVoices.length > 0 ? englishVoices : voices;

  select.innerHTML = '';

  if (listToRender.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Default Voice';
    select.appendChild(opt);
    return;
  }

  listToRender.forEach(voice => {
    const option = document.createElement('option');
    option.value = voice.voiceURI;
    const isNatural =
      voice.name.includes('Natural') ||
      voice.name.includes('Online') ||
      voice.name.includes('Google') ||
      voice.name.includes('Neural');
    option.textContent = `${voice.name} (${voice.lang})${isNatural ? ' ★' : ''}`;
    if (voice.voiceURI === selectedVoiceURI) {
      option.selected = true;
    }
    select.appendChild(option);
  });

  if (!selectedVoiceURI && listToRender.length > 0) {
    const preferred =
      listToRender.find(
        v =>
          v.name.includes('Natural') ||
          v.name.includes('Online') ||
          v.name.includes('Daniel') ||
          v.name.includes('Google')
      ) || listToRender[0];
    if (preferred) {
      selectedVoiceURI = preferred.voiceURI;
      select.value = preferred.voiceURI;
    }
  }
}

function updateSpeechButtons(isPlaying) {
  const stopBtn = document.getElementById('speech-stop-btn');
  if (stopBtn) {
    stopBtn.hidden = !isPlaying;
  }
}

function stopSpeech() {
  if (speechSynth) {
    speechSynth.cancel();
  }
  if (currentSpeakingElement) {
    currentSpeakingElement.classList.remove('speaking');
    currentSpeakingElement.setAttribute('aria-pressed', 'false');
    currentSpeakingElement = null;
    currentSpeakingText = '';
  }
  updateSpeechButtons(false);
}

function speakVerse(text, element, forceRestart = false) {
  if (!speechAvailable) {
    alert('Oral recitation (Text-to-Speech) is not supported in this browser.');
    return;
  }

  // Toggle stop when clicking the same verse (unless explicitly restarting for voice/speed change)
  if (!forceRestart && currentSpeakingElement === element && speechSynth.speaking) {
    stopSpeech();
    return;
  }

  stopSpeech();

  const cleanText = text.replace(/\[.*?\]/g, '').trim();
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.rate = speechRate;
  utterance.pitch = 0.96;

  const voices = speechSynth.getVoices();
  if (selectedVoiceURI) {
    const matchedVoice = voices.find(v => v.voiceURI === selectedVoiceURI);
    if (matchedVoice) utterance.voice = matchedVoice;
  } else {
    const naturalVoice =
      voices.find(
        v =>
          (v.name.includes('Natural') ||
            v.name.includes('Google') ||
            v.name.includes('Daniel') ||
            v.name.includes('Arthur')) &&
          v.lang.startsWith('en')
      ) || voices.find(v => v.lang.startsWith('en'));
    if (naturalVoice) utterance.voice = naturalVoice;
  }

  currentSpeakingElement = element;
  currentSpeakingText = text;
  element.classList.add('speaking');
  element.setAttribute('aria-pressed', 'true');
  updateSpeechButtons(true);

  const clearIfCurrent = () => {
    if (currentSpeakingElement === element) {
      element.classList.remove('speaking');
      element.setAttribute('aria-pressed', 'false');
      currentSpeakingElement = null;
      currentSpeakingText = '';
      updateSpeechButtons(false);
    }
  };

  utterance.onend = clearIfCurrent;
  utterance.onerror = clearIfCurrent;

  speechSynth.speak(utterance);
}

// Chapter Navigation
function syncActiveChip(chapterId) {
  const idStr = String(chapterId);
  document.querySelectorAll('.chip-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.chapter === idStr);
  });
}

function goToChapter(identifier) {
  if (parsedChapters.length === 0) return;

  let targetIndex = parsedChapters.findIndex(
    c => String(c.number).toLowerCase() === String(identifier).toLowerCase()
  );
  if (targetIndex === -1) {
    if (typeof identifier === 'number') {
      targetIndex = Math.max(0, Math.min(parsedChapters.length - 1, identifier));
    } else {
      targetIndex = 0;
    }
  }

  const targetChap = parsedChapters[targetIndex];
  currentChapterNum = String(targetChap.number);

  syncActiveChip(currentChapterNum);
  updateStatusDisplay();

  const targetEl = document.getElementById(`chapter-${targetChap.number}`);
  if (targetEl) {
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function navigateStep(direction) {
  if (parsedChapters.length === 0) return;
  const currentIndex = parsedChapters.findIndex(
    c => String(c.number) === String(currentChapterNum)
  );
  const baseIndex = currentIndex === -1 ? 0 : currentIndex;
  const newIndex = baseIndex + direction;
  if (newIndex >= 0 && newIndex < parsedChapters.length) {
    goToChapter(parsedChapters[newIndex].number);
  }
}

function updateStatusDisplay() {
  const display = document.getElementById('curr-status-display');
  if (display) {
    const totalSections = ENOCH_SECTIONS.length;
    const sec = ENOCH_SECTIONS.find(s => s.id === currentSectionId);
    const secTitle = sec ? sec.title : '';
    display.textContent = `Scroll ${toRomanScroll(currentSectionId)} of ${toRomanScroll(totalSections)} · ${secTitle}`;
  }

  // Check actual availability of previous/next sections
  const prevBtn = document.getElementById('prev-sec-btn');
  const nextBtn = document.getElementById('next-sec-btn');
  const hasPrev = ENOCH_SECTIONS.some(s => s.id === currentSectionId - 1 && s.status === 'available');
  const hasNext = ENOCH_SECTIONS.some(s => s.id === currentSectionId + 1 && s.status === 'available');
  if (prevBtn) prevBtn.disabled = !hasPrev;
  if (nextBtn) nextBtn.disabled = !hasNext;
}

// Clear search UI state cleanly
function clearSearchUI(rerender = false) {
  const desktopInput = document.getElementById('quick-search');
  const mobileInput = document.getElementById('mobile-quick-search');
  const desktopCount = document.getElementById('search-count');
  const mobileCount = document.getElementById('mobile-search-count');
  const navBtns = document.getElementById('search-nav-btns');
  const clearBtn = document.getElementById('search-clear-btn');

  if (desktopInput) desktopInput.value = '';
  if (mobileInput) mobileInput.value = '';
  if (desktopCount) desktopCount.textContent = '';
  if (mobileCount) mobileCount.textContent = '';
  if (navBtns) navBtns.hidden = true;
  if (clearBtn) clearBtn.hidden = true;

  searchMarks = [];
  activeMatchIndex = -1;

  if (rerender) {
    renderCurrentContent();
  }
}

// Section Selector
function selectSection(secId, targetChapter = null) {
  if (!RAW_SECTIONS[secId]) return;
  stopSpeech();
  clearSearchUI(false);

  currentSectionId = secId;
  safeSetItem('enoch_current_section', secId);

  parsedChapters = parseSectionMarkdown(RAW_SECTIONS[secId]);
  currentChapterNum = targetChapter
    ? String(targetChapter)
    : parsedChapters[0]
      ? String(parsedChapters[0].number)
      : '1';

  renderSectionsSidebar();
  renderChapterChips();
  renderCurrentContent();
  updateStatusDisplay();

  if (targetChapter) {
    goToChapter(targetChapter);
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

// Font Size Controls
function setFontSize(size) {
  currentFontSize = Math.min(32, Math.max(15, size));
  document.documentElement.style.setProperty('--user-font-size', `${currentFontSize}px`);
  safeSetItem('enoch_fontsize', currentFontSize);
}

// Theme Controls ('parchment' | 'lamp' | 'stone')
function setTheme(theme) {
  const validTheme = THEME_CONFIG[theme] ? theme : 'parchment';
  activeTheme = validTheme;
  document.documentElement.setAttribute('data-theme', validTheme);
  safeSetItem('enoch_theme_v2', validTheme);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg-nav').trim();
    if (bg) themeMeta.setAttribute('content', bg);
  }

  const iconEl = document.querySelector('.theme-icon');
  const btn = document.getElementById('theme-toggle-btn');
  const cfg = THEME_CONFIG[validTheme];
  if (iconEl) {
    iconEl.innerHTML = cfg.icon;
  }
  if (btn) {
    btn.title = `${cfg.label} — click for ${cfg.nextLabel}`;
    btn.setAttribute('aria-label', `Current surface: ${cfg.label}. Switch to ${cfg.nextLabel}`);
  }
}

function cycleTheme() {
  if (activeTheme === 'parchment') setTheme('lamp');
  else if (activeTheme === 'lamp') setTheme('stone');
  else setTheme('parchment');
}

// Sidebar Drawer (mobile) & Collapsible Index (desktop)
function openSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  const toggleBtn = document.getElementById('toggle-sidebar-btn');

  if (window.innerWidth <= 900) {
    sidebar?.classList.add('open');
    overlay?.classList.add('active');
  } else {
    sidebar?.classList.remove('collapsed');
  }
  toggleBtn?.setAttribute('aria-expanded', 'true');
}

function closeSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  const toggleBtn = document.getElementById('toggle-sidebar-btn');

  if (window.innerWidth <= 900) {
    sidebar?.classList.remove('open');
    overlay?.classList.remove('active');
  } else {
    sidebar?.classList.add('collapsed');
  }
  toggleBtn?.setAttribute('aria-expanded', 'false');
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;

  if (window.innerWidth <= 900) {
    if (sidebar.classList.contains('open')) closeSidebar();
    else openSidebar();
  } else {
    if (sidebar.classList.contains('collapsed')) openSidebar();
    else closeSidebar();
  }
}

// Reading Progress Bar & Scroll Spy (handles both numeric & 91-a / 91-b chapters)
function handleScroll() {
  const scrollTop = Math.max(window.scrollY || 0, document.documentElement.scrollTop || 0);
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const atBottom = docHeight > 0 && scrollTop >= docHeight - 6;
  const progress = atBottom ? 100 : docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;

  const bar = document.getElementById('reading-progress');
  if (bar) bar.style.width = `${progress}%`;

  const backToTop = document.getElementById('back-to-top');
  if (backToTop) {
    backToTop.classList.toggle('show', scrollTop > 400);
  }

  const chapterElements = document.querySelectorAll('.chapter-block');
  if (chapterElements.length === 0) return;

  let activeEl = null;
  if (atBottom) {
    activeEl = chapterElements[chapterElements.length - 1];
  } else {
    for (const el of chapterElements) {
      const rect = el.getBoundingClientRect();
      if (rect.top <= 200) {
        activeEl = el;
      } else {
        break;
      }
    }
    if (!activeEl) activeEl = chapterElements[0];
  }

  if (activeEl) {
    const match = activeEl.id.match(/^chapter-(.+)$/);
    if (match) {
      const activeId = match[1];
      if (activeId !== String(currentChapterNum)) {
        currentChapterNum = activeId;
        syncActiveChip(activeId);
      }
    }
  }
}

// Highlight & scroll to a specific search match index
function focusSearchMatch(index) {
  if (searchMarks.length === 0) return;
  const wrapped = ((index % searchMarks.length) + searchMarks.length) % searchMarks.length;

  if (activeMatchIndex >= 0 && searchMarks[activeMatchIndex]) {
    searchMarks[activeMatchIndex].classList.remove('current-match');
  }

  activeMatchIndex = wrapped;
  const target = searchMarks[activeMatchIndex];
  target.classList.add('current-match');
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });

  // Immediately sync active chapter chip to the matched chapter
  const chapterEl = target.closest('.chapter-block');
  if (chapterEl) {
    const match = chapterEl.id.match(/^chapter-(.+)$/);
    if (match) {
      currentChapterNum = match[1];
      syncActiveChip(match[1]);
    }
  }

  const statusText = `${activeMatchIndex + 1}/${searchMarks.length}`;
  const desktopCount = document.getElementById('search-count');
  const mobileCount = document.getElementById('mobile-search-count');
  if (desktopCount) desktopCount.textContent = statusText;
  if (mobileCount) mobileCount.textContent = statusText;
}

// Try matching a chapter query across the current section (or all sections)
function findChapterByQuery(rawQuery) {
  const chapQuery = rawQuery.match(/^(?:chapter|chap|ch\.?|caput)?\s*(\d+(?:-[ab])?|[ivxlcdm]+(?:-[ab])?)$/i);
  if (!chapQuery) return null;

  const token = chapQuery[1].toLowerCase();

  // Check current section first
  const localMatch = parsedChapters.find(
    c => c.number.toLowerCase() === token || (c.roman && c.roman.toLowerCase() === token)
  );
  if (localMatch) {
    return { sectionId: currentSectionId, chapterNum: localMatch.number };
  }

  // Check all other available sections
  for (const sec of ENOCH_SECTIONS) {
    if (sec.status !== 'available' || sec.id === currentSectionId || !RAW_SECTIONS[sec.id]) continue;
    const chaps = parseSectionMarkdown(RAW_SECTIONS[sec.id]);
    const hit = chaps.find(
      c => c.number.toLowerCase() === token || (c.roman && c.roman.toLowerCase() === token)
    );
    if (hit) {
      return { sectionId: sec.id, chapterNum: hit.number };
    }
  }

  return null;
}

// Search (Supports both Chapter Jumping and Verse Text Highlighting)
function handleSearch(query) {
  const trimmed = query.trim();
  const desktopCount = document.getElementById('search-count');
  const mobileCount = document.getElementById('mobile-search-count');
  const navBtns = document.getElementById('search-nav-btns');
  const clearBtn = document.getElementById('search-clear-btn');

  // Keep desktop and mobile inputs synced
  const desktopInput = document.getElementById('quick-search');
  const mobileInput = document.getElementById('mobile-quick-search');
  if (desktopInput && desktopInput.value !== query) desktopInput.value = query;
  if (mobileInput && mobileInput.value !== query) mobileInput.value = query;

  if (!trimmed) {
    clearSearchUI(true);
    return;
  }

  if (clearBtn) clearBtn.hidden = false;

  // Check if user is seeking a specific chapter (e.g. "14", "Chapter 38", "91-b", "XIV")
  const isExplicitChapterQuery = /^(?:chapter|chap|ch\.?|caput)\s+/i.test(trimmed) || /^\d+(?:-[ab])?$/i.test(trimmed);
  if (isExplicitChapterQuery) {
    const chapTarget = findChapterByQuery(trimmed);
    if (chapTarget) {
      if (navBtns) navBtns.hidden = true;
      if (chapTarget.sectionId !== currentSectionId) {
        selectSection(chapTarget.sectionId, chapTarget.chapterNum);
        // Restore query feedback briefly after switching scroll
        if (desktopInput) desktopInput.value = trimmed;
        if (mobileInput) mobileInput.value = trimmed;
        if (clearBtn) clearBtn.hidden = false;
      } else {
        renderCurrentContent();
        goToChapter(chapTarget.chapterNum);
      }
      const badge = `Ch. ${chapTarget.chapterNum}`;
      if (desktopCount) desktopCount.textContent = badge;
      if (mobileCount) mobileCount.textContent = badge;
      return;
    }
  }

  // Otherwise search verse text in the current scroll
  renderCurrentContent(trimmed);

  if (searchMarks.length > 0) {
    if (navBtns) navBtns.hidden = searchMarks.length <= 1;
    focusSearchMatch(0);
  } else {
    if (navBtns) navBtns.hidden = true;
    if (desktopCount) desktopCount.textContent = '0 found';
    if (mobileCount) mobileCount.textContent = '0 found';
  }
}

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
  // Restore saved section preference or default to 1
  const savedSec = parseInt(safeGetItem('enoch_current_section'), 10);
  if (savedSec && RAW_SECTIONS[savedSec]) {
    currentSectionId = savedSec;
  }

  // Parse Initial Section Data
  parsedChapters = parseSectionMarkdown(RAW_SECTIONS[currentSectionId] || RAW_SECTIONS[1]);
  currentChapterNum = parsedChapters[0] ? String(parsedChapters[0].number) : '1';

  // Restore saved preferences (defaults to 2,000-year-old 'parchment' scroll)
  const savedTheme = safeGetItem('enoch_theme_v2') || 'parchment';
  setTheme(savedTheme);

  const savedSize = parseInt(safeGetItem('enoch_fontsize'), 10);
  if (savedSize && !isNaN(savedSize)) {
    setFontSize(savedSize);
  }

  // Restore saved voice settings
  const savedRate = safeGetItem('enoch_speech_rate');
  const slider = document.getElementById('speed-slider');
  const valDisplay = document.getElementById('speed-val');
  if (savedRate && !isNaN(parseFloat(savedRate))) {
    speechRate = parseFloat(savedRate);
  }
  if (slider) slider.value = speechRate;
  if (valDisplay) valDisplay.textContent = `${speechRate.toFixed(2)}x`;

  const savedVoice = safeGetItem('enoch_speech_voice');
  if (savedVoice) {
    selectedVoiceURI = savedVoice;
  }

  // Populate Voices when ready
  if (speechSynth) {
    populateVoiceList();
    if (speechSynth.onvoiceschanged !== undefined) {
      speechSynth.onvoiceschanged = populateVoiceList;
    }
  }

  // Render components
  renderSectionsSidebar();
  renderChapterChips();
  renderCurrentContent();
  handleScroll();

  // Sidebar controls
  document.getElementById('toggle-sidebar-btn')?.addEventListener('click', toggleSidebar);
  document.getElementById('close-sidebar-btn')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebar-overlay')?.addEventListener('click', closeSidebar);

  // Theme switcher
  document.getElementById('theme-toggle-btn')?.addEventListener('click', cycleTheme);

  // Audio controls
  document.getElementById('speech-stop-btn')?.addEventListener('click', stopSpeech);

  document.getElementById('speech-toggle-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const popover = document.getElementById('speech-settings-popover');
    const btn = document.getElementById('speech-toggle-btn');
    if (popover) {
      const isOpen = popover.classList.toggle('open');
      btn?.setAttribute('aria-expanded', String(isOpen));
    }
  });

  // Close speech popover when clicking outside
  document.addEventListener('click', (e) => {
    const popover = document.getElementById('speech-settings-popover');
    const btn = document.getElementById('speech-toggle-btn');
    if (popover && popover.classList.contains('open')) {
      if (!popover.contains(e.target) && !btn?.contains(e.target)) {
        popover.classList.remove('open');
        btn?.setAttribute('aria-expanded', 'false');
      }
    }
  });

  // Voice Selection Dropdown (fixed: restarts active verse with new voice instead of stopping!)
  document.getElementById('voice-select')?.addEventListener('change', (e) => {
    selectedVoiceURI = e.target.value;
    safeSetItem('enoch_speech_voice', selectedVoiceURI);
    if (currentSpeakingElement && currentSpeakingText && speechSynth?.speaking) {
      speakVerse(currentSpeakingText, currentSpeakingElement, true);
    }
  });

  // Speed Slider
  slider?.addEventListener('input', (e) => {
    speechRate = parseFloat(e.target.value);
    safeSetItem('enoch_speech_rate', speechRate);
    if (valDisplay) valDisplay.textContent = `${speechRate.toFixed(2)}x`;
  });

  slider?.addEventListener('change', () => {
    if (currentSpeakingElement && currentSpeakingText && speechSynth?.speaking) {
      speakVerse(currentSpeakingText, currentSpeakingElement, true);
    }
  });

  // Font size controls
  document.getElementById('font-increase-btn')?.addEventListener('click', () => setFontSize(currentFontSize + 2));
  document.getElementById('font-decrease-btn')?.addEventListener('click', () => setFontSize(currentFontSize - 2));
  document.getElementById('font-reset-btn')?.addEventListener('click', () => setFontSize(20));

  // Footer Section Navigation
  document.getElementById('prev-sec-btn')?.addEventListener('click', () => {
    const prevId = currentSectionId - 1;
    const prevSec = ENOCH_SECTIONS.find(s => s.id === prevId);
    if (prevSec && prevSec.status === 'available') selectSection(prevId);
  });
  document.getElementById('next-sec-btn')?.addEventListener('click', () => {
    const nextId = currentSectionId + 1;
    const nextSec = ENOCH_SECTIONS.find(s => s.id === nextId);
    if (nextSec && nextSec.status === 'available') selectSection(nextId);
  });

  // Back to top
  document.getElementById('back-to-top')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Scroll listener
  window.addEventListener('scroll', handleScroll, { passive: true });

  // Quick search (desktop + mobile)
  const wireSearchInput = (inputEl, closeDrawerOnEnter = false) => {
    if (!inputEl) return;
    let debounceTimer;
    inputEl.addEventListener('input', (e) => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        handleSearch(e.target.value);
      }, 220);
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (searchMarks.length > 0) {
          focusSearchMatch(e.shiftKey ? activeMatchIndex - 1 : activeMatchIndex + 1);
        } else {
          handleSearch(inputEl.value);
        }
        if (closeDrawerOnEnter && window.innerWidth <= 900) {
          closeSidebar();
        }
      } else if (e.key === 'Escape') {
        clearSearchUI(true);
        inputEl.blur();
      }
    });
  };

  wireSearchInput(document.getElementById('quick-search'), false);
  wireSearchInput(document.getElementById('mobile-quick-search'), true);

  document.getElementById('search-prev-btn')?.addEventListener('click', () => {
    focusSearchMatch(activeMatchIndex - 1);
  });
  document.getElementById('search-next-btn')?.addEventListener('click', () => {
    focusSearchMatch(activeMatchIndex + 1);
  });
  document.getElementById('search-clear-btn')?.addEventListener('click', () => {
    clearSearchUI(true);
    document.getElementById('quick-search')?.focus();
  });

  // Keyboard navigation (ArrowLeft / ArrowRight for chapters; Escape closes popovers/drawer)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const popover = document.getElementById('speech-settings-popover');
      if (popover?.classList.contains('open')) {
        popover.classList.remove('open');
        document.getElementById('speech-toggle-btn')?.setAttribute('aria-expanded', 'false');
      }
      if (window.innerWidth <= 900 && document.getElementById('sidebar')?.classList.contains('open')) {
        closeSidebar();
      }
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const active = document.activeElement;
    if (
      active &&
      (['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) || active.isContentEditable)
    ) {
      return;
    }

    if (e.key === 'ArrowRight') {
      navigateStep(1);
    } else if (e.key === 'ArrowLeft') {
      navigateStep(-1);
    }
  });
});
