/* Presentation only. The original textarea is the sole editable source. */
(function (root) {
  'use strict';
  const doc = root.document, input = doc.getElementById('codeInput');
  if (!input) return; // headless production-script harness
  const $ = id => doc.getElementById(id), select = $('editorFunction'), lines = $('editorLines');
  const fold = $('editorFold'), folded = $('editorFolded'), gutter = lines.parentElement;
  const highlights = $('editorHighlights'), location = $('editorLocation');
  let source = null, functions = [], starts = [0], pairs = new Map(), current = null, timer, isFolded = false;
  let firstRow = -1, lastRow = -1, rows = [], activeLine = 0, rangeFirst = -1, rangeLast = -1, pair = [];
  const match = { '(': ')', '[': ']', '{': '}' };
  function lineIndex(offset) {
    let lo = 0, hi = starts.length;
    while (lo + 1 < hi) {
      const middle = (lo + hi) >>> 1;
      if (starts[middle] <= offset) lo = middle; else hi = middle;
    }
    return lo;
  }
  function functionRanges(s) {
    // Reuse the existing protected-text projection and Tree-sitter API.
    const ranges = root.ino2ubiSyntax.withTree(s, tree => {
      const result = [], stack = [tree];
      while (stack.length) {
        const node = stack.pop();
        if (node.type === 'function_definition') {
          const body = node.childForFieldName('body'), decl = node.childForFieldName('declarator');
          if (body && decl && body.type === 'compound_statement') result.push({
            start: node.startIndex, end: node.endIndex, bodyStart: body.startIndex, bodyEnd: body.endIndex,
            name: s.slice(decl.startIndex, decl.endIndex).replace(/\s+/g, ' ')
          });
        }
        for (let i = node.namedChildCount - 1; i >= 0; i--) stack.push(node.namedChild(i));
      }
      return result;
    });
    // A missing semicolon need not hide otherwise balanced, ordinary functions.
    // Do not invent ranges across unresolved conditional compilation.
    let result = ranges;
    if (!result && !cppDirectives(s).some(d => /^(?:if|ifdef|ifndef|elif|else|endif)$/.test(d.kind))) {
      const entries = {}, others = parseFunctions(s, entries);
      result = [...Object.values(entries), ...Object.values(others)].map(f => ({
        start: f.start, end: f.end, bodyStart: f.bodyOpen, bodyEnd: f.end,
        name: f.name + '(' + f.params + ')'
      }));
    }
    return (result || []).filter(f => Number.isInteger(f.start) && f.start >= 0 && f.end <= s.length &&
      f.start <= f.bodyStart && f.bodyStart < f.bodyEnd && s[f.bodyStart] === '{' && s[f.bodyEnd - 1] === '}')
      .sort((a, b) => a.start - b.start);
  }
  function bracketPairs(s) {
    const result = new Map(), stack = [], directives = cppDirectives(s);
    let directiveIndex = 0;
    for (const token of cppLexemes(s)) {
      // Never match braces inside strings, raw literals, comments or directives.
      while (directives[directiveIndex]?.end <= token.pos) {
        if (/^(?:if|ifdef|ifndef|elif|else|endif)$/.test(directives[directiveIndex].kind)) stack.length = 0;
        directiveIndex++;
      }
      if (token.kind || directives[directiveIndex]?.position <= token.pos) continue;
      if (Object.hasOwn(match, token.text)) stack.push(token);
      else if ([')', ']', '}'].includes(token.text)) {
        const open = stack.pop();
        if (open && match[open.text] === token.text) {
          result.set(open.pos, token.pos); result.set(token.pos, open.pos);
        } else stack.length = 0;
      }
    }
    return result;
  }
  function unfold() {
    if (!isFolded) return;
    isFolded = false; folded.hidden = true; input.hidden = false; gutter.hidden = false; highlights.hidden = false;
    fold.textContent = 'Свернуть функцию';
  }
  function metrics() {
    const style = root.getComputedStyle(input);
    return { h: parseFloat(style.lineHeight) || 19.5, x: parseFloat(style.paddingLeft) || 16,
      y: parseFloat(style.paddingTop) || 16, height: input.clientHeight || 460 };
  }
  function paint() {
    if (isFolded) return;
    const { h, x, y, height } = metrics();
    const first = Math.max(0, Math.floor(input.scrollTop / h) - 2);
    const last = Math.min(starts.length, first + Math.ceil(height / h) + 6);
    if (first !== firstRow || last !== lastRow) {
      firstRow = first; lastRow = last; rows = [];
      const frag = doc.createDocumentFragment();
      for (let i = first; i < last; i++) {
        const row = doc.createElement('div'); row.className = 'editor-line'; row.textContent = i + 1;
        frag.append(row); rows.push(row);
      }
      lines.replaceChildren(frag);
    }
    lines.style.transform = `translateY(${first * h - input.scrollTop}px)`;
    const pairLines = pair.map(lineIndex);
    rows.forEach((row, i) => {
      const n = first + i;
      row.classList.toggle('in-function', rangeFirst >= 0 && n >= rangeFirst && n <= rangeLast);
      row.classList.toggle('boundary', n === rangeFirst || n === rangeLast);
      row.classList.toggle('current', n === activeLine);
      row.classList.toggle('paired', pairLines.includes(n));
    });
    highlights.replaceChildren();
    const visible = n => n >= first && n < last;
    for (const n of new Set([rangeFirst, rangeLast])) if (n >= 0 && visible(n)) {
      const bar = doc.createElement('div'); bar.className = 'editor-boundary-highlight';
      bar.style.top = `${y + n * h - input.scrollTop}px`; bar.style.height = `${h}px`; highlights.append(bar);
    }
    for (const pos of pair) {
      const n = lineIndex(pos);
      if (!visible(n)) continue;
      // Measure with the same native monospace font and tab stops as the textarea.
      const measure = doc.createElement('span'); measure.className = 'editor-measure';
      measure.textContent = source.slice(starts[n], pos);
      highlights.append(measure);
      const left = measure.getBoundingClientRect().width;
      measure.textContent = source[pos];
      const width = measure.getBoundingClientRect().width || 8;
      measure.remove();
      const mark = doc.createElement('div'); mark.className = 'editor-bracket-highlight';
      mark.style.left = `${x + left - input.scrollLeft}px`; mark.style.top = `${y + n * h - input.scrollTop}px`;
      mark.style.width = `${width}px`; mark.style.height = `${h}px`; highlights.append(mark);
    }
  }
  function refresh(force = false) {
    const s = input.value;
    if (s !== source || force) {
      unfold(); source = s; starts = [0];
      for (let i = 0; i < s.length; i++) if (s[i] === '\n') starts.push(i + 1);
      try { functions = functionRanges(s); } catch (_) { functions = []; }
      try { pairs = bracketPairs(s); } catch (_) { pairs = new Map(); }
      select.replaceChildren(new root.Option('— выбрать функцию —', ''));
      select.disabled = false;
      functions.forEach((f, i) => select.add(new root.Option(`${lineIndex(f.start) + 1}: ${f.name}`, String(i))));
      firstRow = lastRow = -1;
    }
    if (isFolded) return;
    select.disabled = false;
    const pos = input.selectionStart;
    current = functions.filter(f => f.start <= pos && pos < f.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0] ||
      functions.find(f => pos === f.end) || null;
    rangeFirst = current ? lineIndex(current.start) : -1;
    rangeLast = current ? lineIndex(current.end - 1) : -1;
    activeLine = lineIndex(pos);
    const bracket = pairs.has(pos) ? pos : pairs.has(pos - 1) ? pos - 1 : null;
    pair = bracket === null ? [] : [bracket, pairs.get(bracket)];
    select.value = current ? String(functions.indexOf(current)) : '';
    fold.disabled = !current;
    location.textContent = `Строка ${activeLine + 1}` + (current ? ` · функция ${rangeFirst + 1}–${rangeLast + 1}` : '') +
      (pair.length ? ` · парная скобка: ${lineIndex(pair[1]) + 1}` : '');
    paint();
  }
  function reveal(start, end = start) {
    unfold();
    if (source !== input.value) refresh();
    start = Math.max(0, Math.min(input.value.length, start));
    end = Math.max(start, Math.min(input.value.length, end));
    input.focus(); input.setSelectionRange(start, end);
    const { h, x } = metrics();
    input.scrollTop = Math.max(0, (lineIndex(start) - 2) * h);
    const measure = doc.createElement('span'); measure.className = 'editor-measure';
    measure.textContent = source.slice(starts[lineIndex(start)], start); highlights.append(measure);
    const left = measure.getBoundingClientRect().width; measure.remove();
    if (input.clientWidth && (left + x < input.scrollLeft || left + x > input.scrollLeft + input.clientWidth - 64))
      input.scrollLeft = Math.max(0, left - 48);
    refresh();
  }
  function diagnosticRange(source, offset, code, plan) {
    if (plan?.source === source && plan.edits.every(e => Number.isInteger(e.start) && Number.isInteger(e.end) &&
      e.start >= 0 && e.end >= e.start && e.end <= source.length && source.slice(e.start, e.end) === e.before)) {
      // The C-string rule surrounds both operands with insertions and replaces the operator.
      // Select the entire confirmed expression, excluding a separate header insertion.
      if (code === root.ino2ubiCStringCheck.code && plan.edits.length >= 3) {
        const [left, op, right] = plan.edits.slice(-3);
        if (left.start === left.end && right.start === right.end && left.start <= op.start &&
            op.start <= offset && offset < op.end && op.end <= right.end) return [left.start, right.end];
      }
      const edit = plan.edits.find(e => e.start <= offset && (offset < e.end || e.start === e.end && offset === e.start));
      if (edit) return [edit.start, edit.end];
    }
    if (code === 'CPP-MISSING-SEMICOLON') return [offset, offset];
    // Without a verified edit, show the located identifier, not a guessed replacement.
    for (const token of cppLexemes(source)) {
      if (token.pos > offset) break;
      if (token.pos === offset && !token.kind && /^[A-Za-z_]\w*$/.test(token.text)) return [offset, offset + token.text.length];
    }
    return [offset, Math.min(source.length, offset + 1)];
  }
  function renderDiff(container, plan) {
    const groups = [], s = plan.source;
    for (const edit of [...plan.edits].sort((a,b) => a.start - b.start || a.end - b.end)) {
      const start = edit.start === 0 ? 0 : s.lastIndexOf('\n', edit.start - 1) + 1;
      const newline = s.indexOf('\n', edit.end), end = newline < 0 ? s.length : newline;
      const last = groups.at(-1);
      if (last && start <= last.end) { last.end = Math.max(last.end, end); last.edits.push(edit); }
      else groups.push({ start, end, edits: [edit] });
    }
    const nodes = [];
    for (const group of groups) {
      let cursor = group.start, after = '';
      for (const e of group.edits) { after += s.slice(cursor, e.start) + e.after; cursor = e.end; }
      after += s.slice(cursor, group.end);
      const first = group.edits[0].start;
      nodes.push(doc.createTextNode((nodes.length ? '\n\n' : '') + 'Строка ' + s.slice(0, first).split('\n').length +
        ', столбец ' + (first - group.start + 1) + '\n'));
      for (const [kind, prefix, value] of [['old','− ',s.slice(group.start, group.end)], ['new','+ ',after]]) {
        const span = doc.createElement('span'); span.className = 'diff-' + kind;
        span.textContent = (kind === 'new' ? '\n' : '') + value.split('\n').map(line => prefix + line).join('\n');
        nodes.push(span);
      }
    }
    container.replaceChildren(...nodes);
  }
  select.addEventListener('change', () => {
    const f = functions[Number(select.value)]; if (select.value !== '' && f) reveal(f.start, f.start);
  });
  fold.addEventListener('click', () => {
    if (isFolded) { unfold(); input.focus(); refresh(); return; }
    if (!current || input.value !== source) return;
    const f = current;
    folded.textContent = '// Свернутый обзор (только чтение)\n' + source.slice(0, f.bodyStart + 1) +
      ' /* … тело функции свёрнуто … */ ' + source.slice(f.bodyEnd - 1);
    folded.style.height = `${input.clientHeight || 460}px`;
    folded.hidden = false; input.hidden = true; gutter.hidden = true; highlights.hidden = true; isFolded = true;
    fold.textContent = 'Развернуть / редактировать';
    location.textContent = 'Свёрнутый обзор · исходный код не изменён';
    folded.scrollTop = Math.max(0, (rangeFirst - 1) * metrics().h);
  });
  input.addEventListener('input', () => {
    // Avoid displaying stale ranges while the new source is waiting for analysis.
    if (input.value !== source) {
      select.disabled = true; fold.disabled = true; current = null;
      rangeFirst = rangeLast = -1; pair = []; paint();
      location.textContent = 'Обновление навигации…';
    }
    clearTimeout(timer); timer = setTimeout(() => refresh(), 160);
  });
  for (const event of ['click','keyup','select','focus']) input.addEventListener(event, () => {
    if (input.value === source || event === 'focus' || event === 'click') refresh();
  });
  input.addEventListener('scroll', paint);
  if (root.ResizeObserver) new root.ResizeObserver(paint).observe(input);
  const cppKeywords = /^(?:alignas|alignof|auto|bool|break|case|catch|char|class|const|constexpr|continue|decltype|default|delete|do|double|else|enum|extern|false|float|for|if|inline|int|long|namespace|new|nullptr|private|protected|public|return|short|signed|sizeof|static|struct|switch|template|this|throw|true|try|typedef|typename|union|unsigned|using|virtual|void|volatile|while)$/;
  function highlightNativeCode(code, text, tags) {
    function styleRange(value, style) {
      const span = doc.createElement('span');
      span.className = 'native-code-' + style;
      span.textContent = value;
      code.append(span);
    }
    function highlight(chunk) {
      let start = 0;
      for (const token of cppLexemes(chunk)) {
        const style = ['line', 'block'].includes(token.kind) ? 'comment' :
          token.kind ? 'literal' : cppKeywords.test(token.text) ? 'keyword' : /^\d/.test(token.text) ? 'literal' : '';
        if (!style) continue;
        code.append(chunk.slice(start, token.pos));
        styleRange(token.text, style);
        start = token.pos + token.text.length;
      }
      code.append(chunk.slice(start));
    }
    let start = 0;
    for (const tag of tags || []) {
      highlight(text.slice(start, tag.start));
      styleRange(text.slice(tag.start, tag.end), 'tag');
      start = tag.end;
    }
    highlight(text.slice(start));
  }

  function selectCodeText(node) {
    if (!node.isConnected) return false;
    const range = doc.createRange();
    range.selectNodeContents(node);
    const selection = root.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }

  async function copyCode(text, status, selectFallback, success = 'Код скопирован.') {
    try {
      if (root.navigator.clipboard?.writeText) {
        await root.navigator.clipboard.writeText(text);
        status.textContent = success;
        return true;
      }
    } catch { /* The file origin may not grant clipboard access. */ }
    if (!selectFallback()) return false;
    let copied = false;
    try { copied = doc.execCommand?.('copy'); } catch { /* Keep the selection for manual copying. */ }
    status.textContent = copied ? success : 'Текст выделен. Нажмите Ctrl+C (на Mac ⌘C).';
    return Boolean(copied);
  }

  function renderNativeCode(pane, layout, packageScope) {
    const scopes = { package:'Общая область пакета', common:packageScope ? 'Общая область пакета' : 'Общая область блока',
      instance:'Индивидуальная область блока' };
    const sections = { declare:'Declare', setup:'Setup', loop:'Loop', function:'Functions' };
    const positions = { start:'Начало', insert:'Вставка', stop:'Конец', neitral:'Код функций' };
    const content = doc.createDocumentFragment();
    const fragments = [];
    const status = doc.createElement('p');
    status.className = 'hint';
    status.setAttribute('role', 'status');
    for (const [scope, title] of Object.entries(scopes)) {
      const data = layout[scope];
      if (!data || !Object.values(data).some(parts => parts.length)) continue;
      const heading = doc.createElement('h3');
      heading.textContent = title;
      content.append(heading);
      for (const [section, label] of Object.entries(sections)) {
        if (!data[section]?.length) continue;
        const group = doc.createElement('section');
        group.dataset.scope = scope;
        group.dataset.section = section;
        const heading = doc.createElement('h4');
        heading.textContent = label;
        group.append(heading);
        for (const fragment of data[section]) {
          if (fragment.text) fragments.push(fragment.text);
          const header = doc.createElement('div');
          header.className = 'native-code-fragment';
          const caption = doc.createElement('span');
          const condition = { true:'Если истинно', false:'Если ложно', none:'Всегда' }[fragment.conditionType] ||
            fragment.conditionType;
          const position = positions[fragment.position] || fragment.position;
          const nativePosition = fragment.nativePosition && fragment.nativePosition !== fragment.position ?
            'Позиция в параметрах: ' + (positions[fragment.nativePosition] || fragment.nativePosition) : '';
          caption.textContent = [fragment.name, position, nativePosition, condition, fragment.condition,
            fragment.hiddenInclude ? 'Скрытое подключение' : '', fragment.unavailable ? 'Фрагмент недоступен для просмотра' : '']
            .filter(Boolean).join(' · ');
          const pre = doc.createElement('pre');
          const code = doc.createElement('code');
          highlightNativeCode(code, fragment.text, fragment.tags);
          pre.append(code);
          const copy = doc.createElement('button');
          copy.type = 'button';
          copy.className = 'btn btn-secondary parameter-properties';
          copy.textContent = 'Копировать';
          copy.setAttribute('aria-label', 'Копировать фрагмент ' + (fragment.name || label));
          copy.disabled = !fragment.text;
          copy.addEventListener('click', () => copyCode(fragment.text, status, () => selectCodeText(code), 'Фрагмент скопирован.'));
          header.append(caption, copy);
          group.append(header, pre);
        }
        content.append(group);
      }
    }
    if (!content.childNodes.length) {
      const empty = doc.createElement('p');
      empty.textContent = 'В выбранной области нет доступных фрагментов кода.';
      content.append(empty);
    }
    pane.replaceChildren(status, content);
    pane.scrollTop = 0;
    // Separate adjacent fragments only when neither already supplies a line break.
    return fragments.map((fragment, index) =>
      index && !/[\r\n]$/.test(fragments[index - 1]) && !/^[\r\n]/.test(fragment) ? '\n' + fragment : fragment).join('');
  }

  root.ino2ubiEditorUI = { refresh, reveal, diagnosticRange, renderDiff, renderNativeCode, copyCode, selectCodeText };
  root.ino2ubiSyntax.initialize().then(() => refresh(true));
})(window);
