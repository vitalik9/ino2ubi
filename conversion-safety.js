/* Export-safety checks for Arduino -> shared FLProg sketch.
 * Conservative diagnostics, NOT a substitute for compiling in FLProg.
 * Do not silently rewrite the C++ program to satisfy a check.
 */
(function (root) {
  'use strict';
  const escapeRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lineAt = (s, pos) => String(s).slice(0, pos).split('\n').length;
  const makeIssue = (source, index, id, description) => ({
    id, line: lineAt(source, index), message: 'Проверка преобразования [' + id + '] (строка ' + lineAt(source, index) + '): ' + description
  });
  function preprocessor(source) {
    const result = [];
    // Match directives at the beginning of a line, including indented directives.
    const re = /^[ \t]*#[ \t]*(if|ifdef|ifndef|elif|else|endif|undef|include_next|pragma|error|warning|line|define)\b([^\r\n]*)/gm;
    let hit;
    const active = maskCppRawLiterals(maskComments(source));
    const code = typeof maskNonCode === 'function' ? maskNonCode(source) : source;
    while ((hit = re.exec(active))) {
      const kind = hit[1].toLowerCase(), tail = hit[2];
      if (kind === 'define') {
        if (/^[ \t]+[A-Za-z_]\w*\(/.test(tail))
          result.push(makeIssue(source, hit.index, 'CPP-MACRO', 'функциональный #define не переносится генератором без потери аргументов; вынесите реализацию в обычную функцию или библиотеку.'));
        if (/\\\s*$/.test(hit[0]))
          result.push(makeIssue(source, hit.index, 'CPP-MULTILINE', 'многострочный #define с продолжением \\ не сохраняется полностью.'));
      } else {
        // Conditionals INSIDE setup()/loop()/helper bodies are copied verbatim (A-05); only
        // directives outside every function body are lost by the generator.
        if (/^(?:if|ifdef|ifndef|elif|else|endif)$/.test(kind)) {
          let depth = 0;
          for (let i = 0; i < hit.index; i++) { if (code[i] === '{') depth++; else if (code[i] === '}') depth = Math.max(0, depth - 1); }
          if (depth > 0) continue;
        }
        result.push(makeIssue(source, hit.index, 'CPP-CONDITION', 'директива #' + kind + ' не сохраняется в создаваемом .ubi; нельзя безопасно экспортировать одну ветку условной компиляции.'));
      }
    }
    return result;
  }
  function professionalSource(source,parsed) {
    source=root.ino2ubiReverseProject?.maskPortableOutputMacros(source,parsed) ?? source;
    const issues=[];
    const add=(index,id,message)=>issues.push(makeIssue(source,index,id,message));
    const directives=cppDirectives(source);
    const plain=maskCppDirectives(maskNonCode(source),directives);
    const firstCode=plain.search(/\S/);
    const owned=new Set([...Object.keys(parsed.variables||{}),
      ...Object.values(parsed.functions||{}).map(f=>f.name),
      ...(parsed.static_declarations||[]).map(line=>maskNonCode(String(line)).match(/\b(\w+)\s*(?:\[|\{|=|;)/)?.[1]),
      ...(parsed.extra_declarations||[]).map(line=>cppTypeAlias(String(line))?.name||
        maskNonCode(String(line)).match(/^\s*[\w:]+\s+([A-Za-z_]\w*)\s*(?:\(|\{|=|;)/)?.[1])]);
    const managed=cppManagedDeclarations(parsed);
    const records=managed.records.values();
    for (const object of managed.objects.values()) owned.add(object.name);
    for (const record of records) {
      owned.add(record.name);
      if(record.object) owned.add(record.object);
      if(record.values && !record.scoped) for(const name of record.values) owned.add(name);
    }
    const definitions=new Map((parsed.defines||[]).map(d=>[d.name,d]));
    // Each managed type admits only declarators with proven instance tagging.
    const managedNames=managed.names;
    function recordAliasAllowed(raw,name) {
      const alias=cppTypeAlias(raw);
      if(alias && (alias.type===name || alias.name===name)) return true;
      const record=managedNames.get(name);
      if (record?.methods && cppClassObject(raw,name)) return true;
      return !!record?.values && new RegExp('^\\s*'+escapeRe(name)+'\\s+[A-Za-z_]\\w*\\s*=\\s*(?:[A-Za-z_]\\w*::)?[A-Za-z_]\\w*\\s*;$').test(maskNonCode(raw));
    }
    for (const entry of parsed.declaration_order||[]) {
      if (entry.kind!=='extra') continue;
      const raw=String(parsed.extra_declarations[entry.index]||'');
      const record=managed.records.get(raw);
      if (record) {
        if ([...(record.values||record.fields)].some(field=>definitions.has(field)))
          add(entry.position,'CPP-STRUCT-SCOPE','поле структуры совпадает с именем макроса; требуется проверка раскрытия.');
        if (record.bleBase) {
          const contacts=new Set(Object.entries(parsed.variables||{}).filter(([,info])=>
            ['input','output'].includes(info.role)).map(([name])=>name));
          const parameters=new Map([...Object.entries(parsed.variables||{}),...definitions].filter(([,info])=>info.role==='parameter'));
          const writes=new Set(['=','+=','-=','*=','/=','%=','&=','|=','^=','<<=','>>=','++','--']);
          const stringReaders=new Set(['c_str','length','isEmpty','charAt','equals','equalsIgnoreCase','compareTo','indexOf','lastIndexOf','startsWith','endsWith','substring','toInt','toFloat','toDouble']);
          const watched=new Set([...owned,...definitions.keys()]);
          for (const method of record.methods) {
            const body=raw.slice(method.body,method.end);
            const protectedNames=new Set([...record.fields,...method.names]);
            let locals;
            try { locals=cppLocalBindings(body,watched,protectedNames,'body',name=>watched.has(name),new Set(managedNames.keys())); }
            catch (error) {
              add(entry.position+method.body+(error.cppScopeOffset||0),'BLE-CALLBACK-SCOPE','не подтверждена область имён callback: '+error.message);
              continue;
            }
            const tokens=cppTokens(body);
            for (let i=0;i<tokens.length;i++) {
              const {text:name,pos}=tokens[i];
              if (!contacts.has(name)&&!parameters.has(name)) continue;
              const access=cppNameAccess(tokens,i,locals.isValueName);
              if (access==='member'||access==='plain'&&locals.binding(name,pos)) continue;
              const offset=entry.position+method.body+pos;
              if (contacts.has(name)) {
                add(offset,'BLE-CALLBACK-CONTACT','асинхронный callback обращается к контакту FLProg '+name+'. Для обработчика нужно внутреннее состояние.');
                continue;
              }
              const start=access==='global'&&tokens[i-1]?.text==='::'?i-1:i;
              const previous=tokens[start-1]?.text, next=tokens[i+1]?.text;
              const referenceBinding=['=','{','('].includes(previous)&&['&','&&'].includes(tokens[start-3]?.text);
              if (writes.has(next)||['++','--','&'].includes(previous)||referenceBinding||
                  (parameters.get(name).type==='String'&&next==='.'&&!stringReaders.has(tokens[i+2]?.text)))
                add(offset,'BLE-CALLBACK-PARAMETER','callback может изменить параметр '+name+'. Параметры FLProg должны использоваться как значения только для чтения.');
            }
          }
        }
        continue;
      }
      if (managed.objects.has(raw) || managed.aliases.has(raw)) continue;
      const names=cppTokens(raw).map(t=>t.text);
      for (const name of managedNames.keys()) {
        if (!names.includes(name)) continue;
        const simple=new RegExp('^\\s*'+escapeRe(name)+'\\s+[A-Za-z_]\\w*\\s*;$');
        if (!simple.test(maskNonCode(raw)) && !(recordAliasAllowed(raw,name)))
          add(entry.position,'CPP-STRUCT-SCOPE','сложное глобальное объявление типа '+name+' требует отдельной проверки изоляции.');
      }
    }
    const macroSpecs=new Map(), managedPositions=new Map(), directiveMacros=new Map(), replacementNames=new Map();
    // An ordinary global may be referenced from a replacement list if every
    // expansion is located in a known function and cannot capture a local.
    // For all other uses retain the converter's isolation guard.
    let expansionFunctions, expansionTokens, sourceHelpers;
    function confirmedGlobalReplacement(macro,d,name) {
      const variable=parsed.variables?.[name];
      if (variable?.role!=='variable' || !Number.isInteger(variable.position) || variable.position>=d.position) return false;
      if (!expansionFunctions) {
        const entries={};
        sourceHelpers=parseFunctions(source,entries);
        expansionFunctions=[...Object.values(entries),...Object.values(sourceHelpers)];
        expansionTokens=cppTokens(source);
      }
      if (Object.entries(parsed.functions || {}).some(([key,fn])=>sourceHelpers[key]?.body!==fn.body) ||
          (parsed.codeParts || []).some(part=>cppTokens(String(part.source || '')).some(t=>t.text===macro.name))) return false;
      let found=false;
      for (const [index,token] of expansionTokens.entries()) {
        if (token.text!==macro.name || token.pos>=d.position && token.pos<d.end ||
            !cppMacroReference(macro,expansionTokens,index)) continue;
        if (directives.some(item=>item.position<=token.pos && token.pos<item.end)) return false;
        if (cppNameAccess(expansionTokens,index)!=='plain') return false;
        const fn=expansionFunctions.find(item=>item.bodyOpen<token.pos && token.pos<item.end);
        if (!fn || token.pos<d.end) return false;
        const body=source.slice(fn.bodyOpen+1,fn.end-1);
        try {
          const locals=cppLocalBindings(body,new Set([name,macro.name]),new Set(fn.parsed_params.map(p=>p.name).filter(Boolean)));
          const position=token.pos-fn.bodyOpen-1;
          if (locals.binding(name,position) || locals.binding(macro.name,position)) return false;
        } catch (_) { return false; }
        found=true;
      }
      return found;
    }
    let firstDefine=Infinity, conditionalDepth=0;
    for (const d of directives) {
      if (/^(?:if|ifdef|ifndef|elif|elifdef|elifndef|else|endif)$/.test(d.kind)) {
        if (!d.depth) add(d.position,'CPP-CONDITION','условная директива #'+d.kind+' вне тела функции меняет состав глобального кода.');
        if (d.multiline) add(d.position,'CPP-DIRECTIVE','многострочное условие требует полного препроцессора.');
        // A direct operand of an unconditional #if is evaluated as an integer.
        // Do not infer expansion inside function macros, defined(), or inactive branches.
        if (d.kind==='if' && d.depth && !conditionalDepth) {
          let condition=d.raw.replace(/^#\s*if\s*/, '').trim();
          while (condition.startsWith('(') && condition.endsWith(')')) condition=condition.slice(1,-1).trim();
          const direct=/^!?\s*\(*\s*([A-Za-z_]\w*)\s*\)*$/.exec(condition);
          const comparison=/^([\w.']+)\s*(?:==|!=|<=|>=|<|>)\s*([\w.']+)$/.exec(condition);
          for (const name of new Set((direct || comparison)?.slice(1) || [])) {
            const macro=macroSpecs.get(name);
            if (macro && !macro.parameters && definitions.get(name)?.role!=='parameter' &&
                root.ino2ubiNumberLiterals?.isFloatingLiteral(macro.value))
              add(d.position,'CPP-NUMERIC-CONDITION','условие #if раскрывает вещественный макрос '+name+'. Препроцессору требуется целочисленный операнд.');
          }
        }
        if (/^if(?:def|ndef)?$/.test(d.kind)) conditionalDepth++;
        if (d.kind==='endif') conditionalDepth--;
        continue;
      }
      if (d.kind==='include') {
        if (d.depth || d.position>firstDefine || (firstCode!==-1 && d.position>firstCode))
          add(d.position,'CPP-INCLUDE-ORDER','перенос #include в общую секцию изменил бы порядок относительно макросов или объявлений.');
        if (d.multiline || !/^#[ \t]*include\s+(?:<[^>\r\n]+>|"[^"\r\n]+")\s*$/.test(d.raw))
          add(d.position,'CPP-DIRECTIVE','для #include нужен буквальный путь в кавычках или угловых скобках.');
        continue;
      }
      if (d.kind!=='define') {
        add(d.position,'CPP-DIRECTIVE','директива #'+d.kind+' не переносится безопасно в общий скетч.');
        continue;
      }
      firstDefine=Math.min(firstDefine,d.position);
      if (d.multiline) {
        add(d.position,'CPP-MULTILINE','многострочный #define требует полного препроцессора.');
        continue;
      }
      const macro=cppMacroDefinition(d.raw);
      if (!macro || d.depth) {
        add(d.position,'CPP-MACRO-SCOPE','#define внутри тела или со сложным заголовком может изменить последующие блоки FLProg.');
        continue;
      }
      macroSpecs.set(macro.name,macro);
      managedPositions.set(macro.name,d.position);
      directiveMacros.set(d.position,macro);
      if (!definitions.has(macro.name) && (parsed.defines||[]).some(item=>item.position===d.position))
        add(d.position,'CPP-MACRO-METADATA','объявление '+macro.name+' в исходнике не совпадает с настройками проекта.');
      const parameter=definitions.get(macro.name)?.role==='parameter';
      if (parameter && (macro.parameters || !macro.value))
        add(d.position,'CPP-PARAM-MACRO','параметр '+macro.name+' должен быть объектным #define со значением.');
      const tokens=cppTokens(macro.value);
      const bindings=cppLocalBindings(macro.value);
      if (tokens.some(t=>t.text==='#' || /^(?:__LINE__|__FILE__|__COUNTER__)$/.test(t.text)))
        add(d.position,'CPP-MACRO-TOKENS','макрос '+macro.name+' использует склейку, строкификацию или контекст исходного файла.');
      if (tokens.some(t=>t.text===';' || bindings.binding(t.text,t.pos) ||
          /^(?:typedef|using|struct|class|enum|union)$/.test(t.text)))
        add(d.position,'CPP-MACRO-TOKENS','макрос '+macro.name+' может создавать объявления или операторы вне видимой области.');
      const names=new Set();
      replacementNames.set(macro.name,names);
      for (let i=0;i<tokens.length;i++) {
        const name=tokens[i].text;
        if (macro.parameters?.has(name) || cppNameAccess(tokens,i)==='member') continue;
        if (/^[A-Za-z_]\w*$/.test(name)) names.add(name);
        if ((owned.has(name) || definitions.get(name)?.role==='parameter') && !confirmedGlobalReplacement(macro,d,name))
          add(d.position,'CPP-MACRO-BINDING','для макроса '+macro.name+' не подтверждено сохранение привязки «'+name+'» при раскрытии в FLProg. Передайте значение аргументом.');
      }
    }
    const tokens=cppTokens(source);
    let directiveIndex=0;
    for (let i=0;i<tokens.length;i++) {
      const {text:name,pos}=tokens[i], spec=macroSpecs.get(name);
      if (!spec) continue;
      while (directives[directiveIndex]?.end<=pos) directiveIndex++;
      const hit=directives[directiveIndex];
      const directive=hit?.position<=pos?hit:undefined;
      if (directive?.kind==='include' || !cppMacroReference(spec,tokens,i,directive?.kind)) continue;
      const enclosing=directiveMacros.get(directive?.position);
      if (enclosing?.parameters?.has(name) && tokens[i-1]?.text!=='define') continue;
      if (pos<managedPositions.get(name))
        add(pos,'CPP-MACRO-ORDER','«'+name+'» встречается до его #define. Порядок раскрытия в секциях FLProg изменился бы.');
      if (directive && directive.kind!=='define' && definitions.get(name)?.role==='parameter')
        add(pos,'CPP-PARAM-MACRO','параметр '+name+' недоступен препроцессору FLProg.');
    }
    if (replacementNames.size && !issues.length) {
      const entryPoints={};
      const helpers=parseFunctions(source,entryPoints);
      const closure=new Map();
      for (const name of macroSpecs.keys()) {
        const names=new Set(replacementNames.get(name));
        for (const child of names)
          for (const dependency of replacementNames.get(child)||[]) names.add(dependency);
        closure.set(name,names);
      }
      for (const fn of [...Object.values(entryPoints),...Object.values(helpers)]) {
        if (!fn.body) continue;
        let locals;
        try { locals=cppLocalBindings(fn.body,new Set(),new Set(fn.parsed_params.map(p=>p.name))); }
        catch (_) { continue; } // The scoped generator reports an ambiguous C++ body.
        const offset=source.indexOf(fn.body,fn.bodyOpen+1);
        const tokens=cppTokens(fn.body);
        for (let i=0;i<tokens.length;i++) {
          const {text:name,pos}=tokens[i];
          const macro=macroSpecs.get(name);
          if (!macro || !cppMacroReference(macro,tokens,i)) continue;
          const local=[...closure.get(name)].find(id=>locals.binding(id,pos));
          if (local) add(offset+pos,'CPP-MACRO-BINDING','макрос '+name+' захватывает локальное имя «'+local+'» в '+fn.name+'(). Передайте его аргументом.');
        }
      }
    }
    const globals=String(parsed.global_declarations_raw||'');
    const declarations=maskCppDirectives(maskNonCode(globals),cppDirectives(globals));
    const outsideRecords=cppSupportedStructSource(globals,managed);
    if ([...managed.records.values()].some(record=>record.bleBase)) {
      // Class method bodies receive typed snapshots; global initializers do not.
      const strings=Object.entries(parsed.variables||{}).filter(([,info])=>info.role==='parameter'&&info.type==='String').map(([name])=>name);
      for (const name of strings) {
        const pattern=new RegExp('\\b'+escapeRe(name)+'\\s*\\.\\s*c_str\\s*\\(','g');
        for (const match of outsideRecords.matchAll(pattern))
          add(match.index,'BLE-STRING-SCOPE','глобальное выражение '+name+'.c_str() небезопасно при подстановке строкового параметра FLProg.');
      }
      const tokens=cppTokens(source);
      for (let i=0;i+3<tokens.length;i++) {
        if (/^(?:u8|u|U|L)?R?"/.test(tokens[i].text)&&tokens[i+1].text==='.'&&
            tokens[i+2].text==='c_str'&&tokens[i+3].text==='(')
          add(tokens[i].pos,'BLE-STRING-LITERAL','строковый литерал не имеет метода c_str(); исходное выражение требует исправления.');
      }
    }

    for (const m of outsideRecords
      .matchAll(/(?:^|[;}\n])\s*(namespace\b|template\s*<|using\s+namespace\b|using\s+(?:::)?[A-Za-z_]\w*::|extern[ \t]+(?=\{)|(?:struct|union|enum)\s*(?:[A-Za-z_]\w*\s*)?[:{;])|(\bclass\b)/g)) {
      const construct=m[1] || m[2];
      add(m.index+m[0].lastIndexOf(construct),'CPP-TYPE-SCOPE','глобальная конструкция «'+construct.trim()+'» требует отдельной изоляции имён.');
    }
    let depth=0,start=0;
    for (let i=0;i<declarations.length;i++) {
      const ch=declarations[i];
      if (ch==='{') {
        if (!depth) {
          const head=declarations.slice(start,i);
          if (/^\s*[\w:<>,*&\s]+[A-Za-z_]\w*\s*\([^;{}]*\)\s*(?:noexcept(?:\s*\([^;{}]*\))?|->[^;{}]+)?\s*$/.test(head) &&
              !head.includes('=') && !head.includes('[')) {
            add(start+head.search(/\S/),'CPP-SIGNATURE','определение со сложной сигнатурой не распознано: '+head.trim());
          }
        }
        depth++;
      } else if (ch==='}') {
        depth=Math.max(0,depth-1);
        if (!depth) start=i+1;
      } else if (!depth && ch===';') start=i+1;
    }
    for (const f of Object.values(parsed.functions||{})) {
      if (/^template\s*</.test(f.return_type||''))
        add(f.start||0,'CPP-TYPE-SCOPE','шаблон функции '+f.name+' нельзя преобразовать в обычную перегрузку.');
    }
    for (const [name,record] of managedNames) {
      if (!record.methods) continue;
      const member=new RegExp('(?:^|[;}\\n])[ \\t]*(?:[A-Za-z_][\\w \\t*&]*?[ \\t]+)?'+escapeRe(name)+
        '\\s*::\\s*~?\\s*[A-Za-z_]\\w*\\s*\\(', 'm').exec(outsideRecords);
      if (member)
        add(member.index,'CPP-TYPE-SCOPE','определение метода вне класса '+name+' пока не поддерживается.');
      for (const f of Object.values(parsed.functions||{}))
        if (new RegExp('\\b'+escapeRe(name)+'\\s*::$').test(f.return_type||''))
          add(f.start||0,'CPP-TYPE-SCOPE','определение метода вне класса '+name+' пока не поддерживается.');
    }
    for (const entry of parsed.declaration_order||[]) {
      if (entry.kind!=='extra') continue;
      const decl=String(parsed.extra_declarations[entry.index]||'');
      if (/^\s*(?:typedef|using)\b/.test(decl) && !cppTypeAlias(decl) && !managed.records.has(decl))
        add(entry.position,'CPP-TYPE-ALIAS','поддерживается объявление одного простого псевдонима типа: '+decl);
    }
    return issues;
  }
  function functions(source, parsed) {
    const result = [];
    for (const [key, info] of Object.entries((parsed && parsed.functions) || {})) {
      const name = info.name || key;
      const params = info.params || '';
      const pos = typeof info.start === 'number' ? info.start : source.indexOf(name + '(');
      if (/(^|,)\s*\.\.\.|\(\s*\*/.test(maskNonCode(params)))
        result.push(makeIssue(source, Math.max(0,pos), 'CPP-FUNCTION', 'параметры функции ' + name + ' содержат variadic или указатель на функцию; это не поддержано генератором параметров FLProg.'));
      if (typeof splitTopLevel === 'function') {
        const list = splitTopLevel(params, ',');
        const defaults = list.some(part => typeof findParameterDefault === 'function' && findParameterDefault(part) >= 0);
        if (defaults)
          result.push(makeIssue(source, Math.max(0,pos), 'CPP-DEFAULT', 'функция ' + name + ' использует аргументы по умолчанию, которые не сохраняются в Code Basic; передавайте значения явно и уберите умолчания.'));
        if ((info.parsed_params || []).length !== list.filter(p => p.trim() && p.trim() !== 'void').length ||
            (info.parsed_params || []).some(p => /^_arg\d+$/.test(p.name)))
          result.push(makeIssue(source, Math.max(0,pos), 'CPP-ARGUMENT', 'парсер не сохранил все именованные параметры функции ' + name + '; экспорт остановлен.'));
      }
    }
    return result;
  }
  function callbacks(source, parsed) {
    const result = [], masked = maskNonCode(source);
    const re = /\b(?:esp_now_register_(?:recv|send)_cb|WiFi\s*\.\s*onEvent)\s*\(\s*([A-Za-z_]\w*)\b/g;
    let hit;
    while ((hit = re.exec(masked))) {
      const name = hit[1];
      const handler = Object.values((parsed && parsed.functions) || {}).find(f => f.name === name);
      if (!handler) continue; // Lambda, library callback, or unsupported form: no guessed rewrite.
      const body = maskNonCode(handler.body || '');
      const ports = Object.entries((parsed && parsed.variables) || {}).filter(([n,v]) =>
        ['input','output','parameter'].includes(v.role) && new RegExp('\\b' + escapeRe(n) + '\\b').test(body));
      const macros = ((parsed && parsed.defines) || []).filter(d =>
        d.role === 'parameter' && new RegExp('\\b' + escapeRe(d.name) + '\\b').test(body));
      if (ports.length || macros.length) {
        const names = [...ports.map(([n])=>n),...macros.map(d=>d.name)];
        result.push(makeIssue(source, hit.index, 'CALLBACK-SCOPE',
          'обработчик ' + name + ' обращается к параметрам/портам FLProg (' + names.join(', ') + ') вне гарантированной области видимости; используйте отдельное внутреннее состояние с безопасной синхронизацией.'));
      }
    }
    return result;
  }
  function initializerSafety(source) {
    const result=[];
    const begin = /\bvoid\s+loop\s*\(\s*\)\s*\{/g;
    const masked = maskNonCode(source), match=begin.exec(masked);
    if (!match) return result;
    let depth=1, j=begin.lastIndex;
    for (; j<masked.length && depth; j++) {
      if (masked[j]==='{') depth++;
      else if (masked[j]==='}') depth--;
    }
    const body=masked.slice(begin.lastIndex,j-1);
    const re=/\b(?:BLEDevice\s*::\s*init|esp_now_init)\s*\(/g;
    let hit;
    while ((hit=re.exec(body))) {
      // Error only on direct, unguarded calls. A guarded state-machine retry
      // may be valid and must not be blanket-blocked as an unsafe class.
      let depth=0;
      for (let i=0;i<hit.index;i++) {
        if (body[i]==='{') depth++;
        else if (body[i]==='}') depth=Math.max(0,depth-1);
      }
      const sameLinePrefix=body.slice(body.lastIndexOf('\n',hit.index-1)+1,hit.index);
      const guardedLine=/\bif\s*\([^;{}]*\)\s*$/.test(sameLinePrefix);
      if (depth===0 && !guardedLine)
        result.push(makeIssue(source, begin.lastIndex+hit.index, 'INIT-LOOP',
          'инициализация BLE/ESP-NOW выполняется при каждом проходе loop(); используйте setup() или однократное управление ресурсом.'));
    }
    return result;
  }
  function identifiers(source, parsed, professional) {
    const result = [], vars=parsed.variables||{}, defs=parsed.defines||[], fns=Object.values(parsed.functions||{});
    const seen=new Map();
    function register(name, kind, position) {
      if (!name) return;
      if (seen.has(name)) result.push(makeIssue(source, Math.max(0,position), 'NAME-COLLISION',
        'идентификатор ' + name + ' используется и как ' + seen.get(name) + ', и как ' + kind + '; FLProg не может гарантировать корректное переименование.'));
      else seen.set(name,kind);
    }
    for (const [name,v] of Object.entries(vars)) register(name,'переменная',v.position||0);
    for (const def of defs) register(def.name,'макрос',def.position||0);
    const aliases=new Map();
    const managed=professional && cppManagedDeclarations(parsed);
    if (professional) for (const entry of parsed.declaration_order||[]) {
      if (entry.kind!=='extra') continue;
      const raw=String(parsed.extra_declarations[entry.index]||'');
      const record=managed.records.get(raw);
      if (record) {
        register(record.name,'тип структуры',entry.position);
        register(record.object,'экземпляр структуры',entry.position);
        if(record.values && !record.scoped) for(const name of record.values) register(name,'элемент enum',entry.position);
      }
      const alias=cppTypeAlias(raw);
      if (alias) {
        register(alias.name,'псевдоним типа',entry.position);
        aliases.set(alias.name,alias.type);
      }
    }
    const signatures=new Set();
    for (const fn of fns) {
      const signature=fn.name+'('+cppSignatureKey(fn.params||'',aliases)+')';
      if (!professional || seen.get(fn.name)!=='функция' || signatures.has(signature))
        register(fn.name,'функция',fn.start||0);
      signatures.add(signature);
    }
    const reserved=/\b__ino2ubi_(?:ble_param|string|numeric)_\w+\b/g;
    const masked=maskNonCode(source);
    let m;
    while ((m=reserved.exec(masked))) result.push(makeIssue(source,m.index,'NAME-RESERVED',
      'идентификатор ' + m[0] + ' зарезервирован для внутренних переменных конвертера.'));
    return result;
  }
  function declarationOrder(source, parsed) {
    const result=[], vars=parsed.variables||{};
    const staticDeclarations=(parsed.static_declarations||[]).map(x=>String(x));
    const extraDeclarations=(parsed.extra_declarations||[]).map(x=>String(x));
    const foreign=[...staticDeclarations,...extraDeclarations];
    const foreignNames=[];
    for (const raw of foreign) {
      const decl=maskNonCode(raw);
      // Names from arrays and elementary constructor/object declarations.
      const a=decl.match(/\b([A-Za-z_]\w*)\s*\[[^\]]*\]/);
      const ctor=decl.match(/^\s*(?:[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*\s+)+([A-Za-z_]\w*)\s*\(/);
      const plain=decl.match(/^\s*(?:static\s+|const\s+|volatile\s+)*[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*\s+([A-Za-z_]\w*)\s*(?:=|;)/);
      const name=(a||ctor||plain||[])[1];
      if(name) foreignNames.push(name);
    }
    for(const [name,info] of Object.entries(vars)) {
      if(info.role!=='variable') continue;
      const initializer=String(info.default||'');
      for(const foreignName of foreignNames)
        if(new RegExp('\\b'+escapeRe(foreignName)+'\\b').test(maskNonCode(initializer)))
          result.push(makeIssue(source,source.search(new RegExp('\\b'+escapeRe(name)+'\\b')), 'GLOBAL-ORDER',
            'инициализатор '+name+' зависит от '+foreignName+': FLProg хранит обычные, static и объектные объявления в разных группах и может изменить порядок.'));
    }
    for(const raw of foreign) {
      const decl=maskNonCode(raw);
      for(const name of Object.keys(vars)) {
        if(vars[name].role!=='variable') continue;
        const index=decl.indexOf('=');
        const args=index>=0?decl.slice(index+1):/\b[A-Za-z_]\w*\s*\(/.test(decl)?decl.slice(decl.indexOf('(')):'';
        if(new RegExp('\\b'+escapeRe(name)+'\\b').test(maskNonCode(args)))
          result.push(makeIssue(source, Math.max(0,source.indexOf(raw)), 'GLOBAL-ORDER',
            'глобальное объявление зависит от '+name+': порядок групп объявлений не гарантирует исходную последовательность.'));
      }
    }
    return result;
  }
  function validateXmlText(source) {
    const result=[];
    // XML 1.0 cannot represent most C0 control characters, even as entities.
    const re=/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
    let hit;
    while ((hit=re.exec(source))) result.push(makeIssue(source,hit.index,'XML-CHAR',
      'исходный код содержит управляющий символ U+' + hit[0].charCodeAt(0).toString(16).toUpperCase().padStart(4,'0') + ', недопустимый в XML 1.0.'));
    return result;
  }
  function requiresSingleInstance(source, parsed) {
    const masked = maskNonCode(source);
    return !!((parsed.ble_callbacks || []).length ||
      /\b(?:esp_now_init|esp_now_register_(?:recv|send)_cb|BLEDevice\s*::\s*(?:init|getScan)|WiFi\s*\.\s*(?:begin|onEvent)|Wire\s*\.\s*begin|SPI\s*\.\s*begin|Serial\s*\.\s*begin)\s*\(/.test(masked));
  }
  // Hardware/software resources that exist once per sketch. Each instance of a reusable block
  // runs its own setup(), so such calls are repeated; see compat.js [MULTI-RESOURCE].
  function exclusiveResources(source) {
    const masked = maskNonCode(String(source || ''));
    const rules = [
      ['ESP-NOW (esp_now_init / обработчик приёма-отправки)', /\besp_now_(?:init|register_recv_cb|register_send_cb)\s*\(/, 'ESP-NOW инициализируется один раз, а обработчик приёма/отправки в нём один: второй экземпляр заменит первый.'],
      ['BLE (BLEDevice::init / getScan)', /\bBLEDevice\s*::\s*(?:init|getScan|deinit)\s*\(/, 'Стек BLE общий для всего проекта.'],
      ['Wi-Fi (WiFi.begin / softAP / mode)', /\bWiFi\s*\.\s*(?:begin|softAP|mode|disconnect)\s*\(/, 'Wi-Fi-соединение общее для всего проекта.'],
      ['шина I2C/SPI (Wire.begin / SPI.begin)', /\b(?:Wire|Wire1|SPI)\s*\.\s*begin\s*\(/, 'Шина инициализируется повторно с теми же или другими параметрами.'],
      ['последовательный порт (Serial.begin)', /\bSerial[12]?\s*\.\s*begin\s*\(/, 'Повторная инициализация порта сбрасывает его буферы и скорость.'],
      ['EEPROM/NVS (EEPROM.begin / Preferences)', /\bEEPROM\s*\.\s*begin\s*\(/, 'Области хранения экземпляров могут пересечься.'],
      ['системный таймер FLProg (initFlprogSystemTimer / setFlprogSystemTimerTickPeriod)', /\b(?:initFlprogSystemTimer|setFlprogSystemTimerTickPeriod)\s*\(/, 'Системный таймер хранит один общий период и один callback. Повторная регистрация заменяет обработчик первого экземпляра.'],
      ['аппаратный таймер/LEDC (timerBegin, ledcAttach, ledcSetup)', /\b(?:timerBegin|ledcAttach|ledcSetup|ledcAttachPin)\s*\(/, 'Аппаратные таймеры и каналы LEDC ограничены и общие для проекта.'],
      ['GPIO/ISR (attachInterrupt, detachInterrupt)', /\b(?:attachInterrupt|detachInterrupt|attachInterruptArg)\s*\(/, 'Один GPIO не может независимо обслуживать два конфликтующих обработчика; проверьте распределение пинов и контекст ISR.'],
      ['системный esp_timer (esp_timer_create)', /\besp_timer_(?:create|start_once|start_periodic|delete)\s*\(/, 'Каждый таймер должен иметь отдельный handle, callback и корректный жизненный цикл.'],
      ['FreeRTOS (xTaskCreate / xTaskCreatePinnedToCore)', /\bxTaskCreate(?:PinnedToCore|Static|PinnedToCoreStatic)?\s*\(/, 'Повторное создание задач требует независимых handle/контекстов, защиты общих данных и контроля ресурсов.'],
      ['ESP-IDF GPIO ISR (gpio_isr_handler_add)', /\bgpio_(?:install_isr_service|isr_handler_add|isr_handler_remove)\s*\(/, 'Сервис прерываний общий, а регистрацию пинов и callback нужно согласовать между блоками.']
    ];
    const found = [];
    for (const [what, re, advice] of rules) {
      const m = re.exec(masked);
      if (m) found.push({ what, line: lineAt(source, m.index), advice });
    }
    return found;
  }
  function inspect(source, parsed, {professional=false}={}) {
    const input=String(source||''), state=parsed||{};
    return [...(professional?professionalSource(input,state):preprocessor(input)),...functions(input,state),...callbacks(input,state),
      ...initializerSafety(input),...identifiers(input,state,professional),...declarationOrder(input,state),...validateXmlText(input)];
  }
  root.ino2ubiConversionSafety={inspect,professionalSource,requiresSingleInstance,exclusiveResources};
})(typeof window !== 'undefined' ? window : globalThis);
