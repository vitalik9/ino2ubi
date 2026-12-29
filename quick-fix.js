/* Local, transactional suggestions. Platform replacements are owned by the
 * adaptation module. Syntax positions are owned by the existing parser. */
(function (root) {
  'use strict';

  const protectedText = source => Array.from(cppLexemes(source))
    .filter(token => token.kind).map(token => token.text);
  const syntax = (source, options) => root.ino2ubiSyntax.check(source, options);
  const range = (start, end, before, after) => ({ start, end, before, after });
  const overlaps = (a, b) => a.start < b.end && b.start < a.end || a.start === b.start;

  function apply(source, edits) {
    let cursor = 0;
    let output = '';
    for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
      if (!Number.isInteger(edit.start) || !Number.isInteger(edit.end) || edit.start < cursor || edit.end < edit.start ||
          edit.end > source.length || source.slice(edit.start, edit.end) !== edit.before) return null;
      output += source.slice(cursor, edit.start) + edit.after;
      cursor = edit.end;
    }
    output += source.slice(cursor);
    const original = protectedText(source);
    const updated = protectedText(output);
    return original.length === updated.length && original.every((text, index) => text === updated[index]) ? output : null;
  }

  function statementEnd(source, offset) {
    const tokens = cppTokens(source);
    const last = tokens.findLastIndex(token => token.pos + token.text.length <= offset);
    const token = tokens[last];
    if (!token || token.pos + token.text.length !== offset || /^[{};:(,]$/.test(token.text)) return false;
    if (token.text === ')') {
      let depth = 1;
      for (let index = last - 1; index >= 0; index--) {
        if (tokens[index].text === ')') depth++;
        else if (tokens[index].text === '(' && --depth === 0)
          return !/^(?:if|for|while|switch|catch)$/.test(tokens[index - 1]?.text || '');
      }
      return false;
    }
    return true;
  }

  const rules = [
    {
      code: 'CPP-MULTILINE',
      propose({ directives, issue }) {
        const directive = directives.find(d => d.kind === 'define' && d.multiline && !d.depth &&
          d.position <= issue.offset && issue.offset < d.end);
        if (!directive || protectedText(directive.source).length) return;
        let lineBreaks = '';
        const joined = directive.source.replace(/\\(\r?\n)/g, (_, newline) => {
          lineBreaks += newline;
          return '';
        });
        const macro = cppMacroDefinition(joined);
        if (!macro || macro.parameters || !root.ino2ubiNumberLiterals.isNumericLiteral(macro.value)) return;
        return { reason: 'Записать числовой макрос в одну строку, сохранив его имя, литерал, суффикс и номера следующих строк.',
          edits: [range(directive.position, directive.end, directive.source, joined + lineBreaks)] };
      }
    },
    {
      code: 'CPP-MISSING-SEMICOLON',
      propose({ source, issue, syntaxOptions, directives }) {
        const confirmed = syntax(source, syntaxOptions);
        if (directives.some(d => d.position <= issue.offset && issue.offset <= d.end)) return;
        if (confirmed?.code !== issue.code || confirmed.offset !== issue.offset || !statementEnd(source, issue.offset)) return;
        return { reason: 'Добавить точку с запятой в позиции, подтверждённой Tree-sitter.',
          edits: [range(issue.offset, issue.offset, '', ';')] };
      }
    },
    {
      code: root.ino2ubiCStringCheck.code,
      propose({ comparisons, issue }) {
        const match = comparisons.find(comparison => comparison.offset === issue.offset && comparison.edits);
        if (match) return { reason: match.advice, edits: match.edits };
      }
    },
    {
      code: /^CPP-UNUSED-(?:VARIABLE|PARAMETER)$/,
      propose({ warnings, comparisons, issue }) {
        const match = warnings.find(warning => warning.offset === issue.offset && warning.code === issue.code);
        if (match?.edits && !comparisons.some(item => item.edits && match.guard &&
            item.offset >= match.guard[0] && item.offset < match.guard[1]))
          return { reason: match.reason, edits: match.edits };
      }
    },
    {
      code: 'PLATFORM-MISSING-DEPENDENCY',
      propose({ missing, issue }) {
        const dependency = missing.find(item => item.offset === issue.offset);
        if (!dependency) return;
        return { reason: 'Подключить заголовок <' + dependency.header + '>.',
          edits: [range(dependency.insert, dependency.insert, '', dependency.text)] };
      }
    },
    {
      code: /^(?:ESP8266-LIBRARY|PLATFORM-LIBRARY)$/,
      propose({ directives, adaptation, issue }) {
        const directive = directives.find(item => item.kind === 'include' &&
          item.position <= issue.offset && issue.offset < item.end);
        const header = directive && adaptation?.edits.find(edit => edit.start >= directive.position && edit.end <= directive.end);
        if (!header) return;
        return { reason: header.reason, edits: adaptation.edits.filter(edit => edit.rule === header.rule) };
      }
    }
  ];

  const eligibleWarning = code => code === 'PLATFORM-API' || code === root.ino2ubiCStringCheck.code || root.ino2ubiCppWarnings.fixable(code);

  function plan(source, issues, profile, { syntaxOptions = { flow: true }, dependencyScopeComplete = false,
    native = false, legacyStringParameters, warningOptions = {}, coreOrigin, allowCoreMigration = false } = {}) {
    const singles = new Map();
    const migration = !native && allowCoreMigration && issues.some(issue => issue.code === 'PLATFORM-API') &&
      root.ino2ubiPlatformAdaptation.coreTransition(coreOrigin, profile) ?
      root.ino2ubiPlatformAdaptation.plan(source, coreOrigin, profile) : null;
    if ((profile?.experimental && !migration) || !root.ino2ubiPlatformCompatibility.supported(profile)) return { singles, batch: null };
    const cStringCode = root.ino2ubiCStringCheck.code;
    const eligible = issues.filter(issue => (issue.severity === 'error' || issue.severity === 'warning' && eligibleWarning(issue.code)) && Number.isInteger(issue.offset) &&
      issue.offset >= 0 && issue.source === source);
    const directives = cppDirectives(source);
    const platformError = eligible.some(issue => /^(?:ESP8266-LIBRARY|PLATFORM-LIBRARY)$/.test(issue.code));
    const adaptation = !native && platformError ? root.ino2ubiPlatformAdaptation.plan(source,
      { board: profile.board === 'ESP32' ? 'ESP8266' : 'ESP32' }, profile) : null;
    const missing = !native && dependencyScopeComplete && eligible.some(issue => issue.code === 'PLATFORM-MISSING-DEPENDENCY') ?
      root.ino2ubiLibraryAudit.missingStorage(source, profile) : [];
    const comparisons = eligible.some(issue => issue.code === cStringCode) ? root.ino2ubiCStringCheck.inspect(source, profile,
      { definite: root.ino2ubiPlatformCompatibility.inspect(source, profile).definite, completeScope: !native && dependencyScopeComplete,
        legacyStringParameters }) : [];
    const warnings = eligible.some(issue => root.ino2ubiCppWarnings.fixable(issue.code)) ?
      root.ino2ubiCppWarnings.inspect(source, { definite: root.ino2ubiPlatformCompatibility.inspect(source, profile).definite,
        allowRemoval: !native && dependencyScopeComplete, ...warningOptions }) : [];
    function prepare(edits) {
      const output = apply(source, edits);
      if (output == null || output === source) return null;
      const checked = warningOptions.suffix ?
        root.ino2ubiCppWarnings.wrapped(output, warningOptions.section, warningOptions.suffix).text : output;
      const options = warningOptions.suffix ? { flow: true } : syntaxOptions;
      return !syntax(checked, options) ? { source, output, edits } : null;
    }
    for (const issue of eligible) {
      const matched = issue.code === 'PLATFORM-API' && migration?.edits.find(edit => edit.anchor === issue.offset ||
        (edit.start <= issue.offset && issue.offset < edit.end));
      if (matched) {
        const prepared = prepare(migration.edits.filter(edit => edit.rule === matched.rule));
        if (prepared) singles.set(issue, { ...prepared, reasons: [matched.reason], coreMigration: true });
        continue;
      }
      if (profile.experimental) continue;
      if (native && !['CPP-MISSING-SEMICOLON', cStringCode].includes(issue.code) && !root.ino2ubiCppWarnings.fixable(issue.code)) continue;
      const rule = rules.find(item => typeof item.code === 'string' ? item.code === issue.code : item.code.test(issue.code));
      const suggestion = rule?.propose({ source, issue, syntaxOptions, directives, adaptation, missing, comparisons, warnings });
      const prepared = suggestion && prepare(suggestion.edits);
      if (prepared) singles.set(issue, { ...prepared, reasons: [suggestion.reason] });
    }
    const distinct = [...new Map([...singles.values()].map(item => [JSON.stringify(item.edits), item])).values()];
    const independent = distinct.filter(item => !distinct.some(other => other !== item &&
      item.edits.some(a => other.edits.some(b => overlaps(a, b)))));
    const combined = independent.length > 1 && prepare(independent.flatMap(item => item.edits));
    return { singles, batch: combined ? { ...combined, reasons: independent.flatMap(item => item.reasons), coreMigration: independent.some(item => item.coreMigration) } : null };
  }

  root.ino2ubiQuickFix = Object.freeze({ plan, eligibleWarning, applyEdits: apply });
})(window);
