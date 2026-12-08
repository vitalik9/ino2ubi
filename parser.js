/**
 * Парсер Arduino скетчей (.ino) — извлечение переменных, функций, директив (порт с Python)
 */
const PRIMITIVE_TYPES_LIST = [...PRIMITIVE_TYPES].sort((a, b) => b.length - a.length);
const PRIMITIVE_TYPE_REGEX = new RegExp(
  '^(' + PRIMITIVE_TYPES_LIST.map(t => t.replace(/\s+/g, '\\s+')).join('|') + ')\\b\\s+([\\s\\S]+)$'
);

function maskComments(text,onLineComment) {
  // Length-preserving scanner. A URL, "//" or "/*" inside a C++ string is not a comment.
  let result = '', pos = 0, state = 'normal', escaped = false;
  while (pos < text.length) {
    const c = text[pos], next = text[pos + 1];
    if (state === 'line') {
      if (c === '\n') {
        if (text[pos-1]!=='\\' && !(text[pos-1]==='\r' && text[pos-2]==='\\')) state='normal';
        result += c;
      } else result += ' ';
      pos++; continue;
    }
    if (state === 'block') {
      if (c === '*' && next === '/') { result += '  '; pos += 2; state = 'normal'; }
      else { result += c === '\n' ? '\n' : ' '; pos++; }
      continue;
    }
    if (state === 'string' || state === 'char') {
      result += c;
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if ((state === 'string' && c === '"') || (state === 'char' && c === "'")) state = 'normal';
      pos++; continue;
    }
    if (c === '/' && next === '/') { onLineComment?.(pos); state = 'line'; result += '  '; pos += 2; continue; }
    if (c === '/' && next === '*') { state = 'block'; result += '  '; pos += 2; continue; }
    if (c==='R' && next==='"') {
      const head=/^R"([^\s()\\]{0,16})\(/.exec(text.slice(pos,pos+19));
      if (head) {
        const end=')'+head[1]+'"';
        const close=text.indexOf(end,pos+head[0].length);
        if (close!==-1) {
          result+=text.slice(pos,close+end.length);
          pos=close+end.length;
          continue;
        }
      }
    }
    if (c === '"') state = 'string';
    else if (c === "'") state = 'char';
    result += c; pos++;
  }
  return result;
}

function maskNonCode(text) {
  // Keeps structural braces only; strings containing braces should not close a function.
  return maskCppLiterals(maskComments(text));
}

function maskCppLiterals(text) {
  return text.replace(/(?:u8|[uUL])?R"([^\s()\\]{0,16})\([\s\S]*?\)\1"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    match => match.replace(/[^\n]/g, ' '));
}

function cppTokens(source,commentsMasked=false) {
  const pattern = /(?:u8|[uUL])?R"([^\s()\\]{0,16})\([\s\S]*?\)\1"|(?:u8|[uUL])?"(?:\\.|[^"\\])*"|(?:u8|[uUL])?'(?:\\.|[^'\\])*'|[A-Za-z_]\w*|\d[\w.']*|::|->|\|\||&&|\+\+|--|[^\s]/g;
  return Array.from((commentsMasked?source:maskComments(source)).matchAll(pattern), m => ({text:m[0], pos:m.index}));
}

function cppDirectives(source) {
  const uncommented=maskComments(source), structural=maskCppLiterals(uncommented);
  let cursor=0, depth=0;
  return Array.from(structural.matchAll(/^[ \t]*#(?:[^\r\n]*\\\r?\n)*[^\r\n]*/gm),m=>{
    for (;cursor<m.index;cursor++) {
      if (structural[cursor]==='{') depth++;
      else if (structural[cursor]==='}') depth=Math.max(0,depth-1);
    }
    const position=m.index, end=position+m[0].length;
    cursor=end;
    return {kind:/^\s*#[ \t]*(\w+)/.exec(m[0])?.[1]||'',position,end,depth,
      raw:uncommented.slice(position,end).trim(), source:source.slice(position,end), multiline:/\r?\n/.test(m[0])};
  });
}

function cppMacroDefinition(line) {
  const source=line.trim();
  const head=/^#[ \t]*define[ \t]+([A-Za-z_]\w*)/.exec(source);
  if (!head) return null;
  const tail=source.slice(head[0].length);
  const match=/^(?:\(([^()\r\n]*)\))([\s\S]*)$/.exec(tail);
  if (!match) return tail.startsWith('(')?null:{name:head[1],parameters:null,value:tail.trim()};
  const [,formals,value]=match;
  const args=formals.trim()?formals.split(',').map(s=>s.trim()):[];
  const parameters=new Set(args);
  if (parameters.size!==args.length ||
      args.some((arg,i)=>!/^[A-Za-z_]\w*$/.test(arg) && !(arg==='...' && i===args.length-1))) return null;
  if (parameters.has('...')) parameters.add('__VA_ARGS__');
  return {name:head[1],parameters,value:value.trim()};
}

function cppMacroReference(macro,tokens,index,directiveKind) {
  if (!macro.parameters || tokens[index+1]?.text==='(') return true;
  if (/^(?:ifdef|ifndef|elifdef|elifndef|undef)$/.test(directiveKind)) return true;
  return tokens[index-1]?.text==='defined' ||
    (tokens[index-1]?.text==='(' && tokens[index-2]?.text==='defined');
}

function maskCppDirectives(text,directives) {
  let cursor=0, result='';
  for (const directive of directives) {
    result+=text.slice(cursor,directive.position)+text.slice(directive.position,directive.end).replace(/[^\r\n]/g,' ');
    cursor=directive.end;
  }
  return result+text.slice(cursor);
}

function cppNameAccess(tokens, index, isValueName, allowQualifier=false) {
  const prior=tokens[index-1]?.text || '';
  if (prior==='goto' || (tokens[index+1]?.text===':' && ['','{','}',';'].includes(prior))) return 'member';
  if (!allowQualifier && tokens[index+1]?.text === '::') return 'member';
  let before=index-1;
  if (['template','~'].includes(tokens[before]?.text)) before--;
  const op=tokens[before]?.text;
  if (op==='.' || op==='->') return 'member';
  if (op!=='::') return 'plain';
  // A leading :: after an operator or an expression keyword bypasses local lookup.
  const left=tokens[before-1]?.text || '';
  if (left==='>' || left===')') {
    const open=left==='>'?'<':'(';
    let depth=1;
    for (let i=before-2;i>=0;i--) {
      const t=tokens[i].text;
      if ([';','{','}'].includes(t)) break;
      if (t===left) depth++;
      if (t===open && --depth===0) {
        const prior=tokens[i-1];
        const name=prior?.text || '';
        const qualifier=left==='>' ? /^[A-Za-z_]\w*$/.test(name) && !isValueName?.(name,prior.pos) : name==='decltype';
        return qualifier?'member':'global';
      }
    }
    return 'global';
  }
  return /^[A-Za-z_]\w*$/.test(left) &&
    !/^(?:return|co_return|throw|case|new|delete|sizeof|alignof|decltype|noexcept|const|volatile|and|or|not|xor|bitand|bitor|compl|and_eq|or_eq|xor_eq|not_eq)$/.test(left)
    ? 'member' : 'global';
}

// Recognize bindings in statement bodies without resolving C++ types or overloads.
// Offsets refer to the original text and are shared by tag and parameter rewriting.
function cppLocalBindings(source, watched=new Set(), formalNames=new Set(), region='body', isGlobalValue=()=>false) {
  source=String(source || '');
  const noComments=maskComments(source);
  const branchEnds=[], activeBranches=[];
  const directives=noComments.includes('#')
    ? maskCppLiterals(noComments).matchAll(/^[ \t]*#(?:[^\r\n]*\\\r?\n)*[^\r\n]*/gm) : [];
  let clean='', afterDirective=0;
  for (const match of directives) {
    clean+=noComments.slice(afterDirective,match.index)+match[0].replace(/[^\r\n]/g,' ');
    afterDirective=match.index+match[0].length;
    const directive=/^\s*#[ \t]*(if|ifdef|ifndef|elif|else|endif)\b/.exec(match[0])?.[1];
    if (!directive) continue;
    if (directive==='elif' || directive==='else' || directive==='endif') {
      const start=activeBranches.pop();
      if (start!==undefined) branchEnds.push({start,end:match.index});
    }
    if (directive!=='endif') activeBranches.push(match.index);
  }
  clean+=noComments.slice(afterDirective);
  const tokens=cppTokens(clean,true), size=tokens.length;
  const text=i=>tokens[i]?.text || '';
  const pos=i=>tokens[i]?.pos ?? source.length;
  const id=i=>/^[A-Za-z_]\w*$/.test(text(i));
  const pairs=new Map(), stack=[];
  const closing=new Map([['(',')'],['[',']'],['{','}']]);
  for (let i=0;i<size;i++) {
    const t=text(i);
    if (closing.has(t)) stack.push(i);
    else if (t===closing.get(text(stack[stack.length-1]))) pairs.set(stack.pop(),i);
  }
  const bindings=new Map(), lambdas=[], captures=new Set(), uncertainDeclarators=[];
  const qualifiers=new Set(['const','volatile','static','constexpr','constinit','register','thread_local','mutable']);
  const primitive=new Set(['auto','bool','boolean','byte','char','wchar_t','char16_t','char32_t','short','int','long',
    'signed','unsigned','float','double','void','size_t','String',...PRIMITIVE_TYPES_LIST]);
  const keywords=new Set(['return','co_return','throw','delete','new','goto','continue','break','case','default',
    'static_assert','else','do','try','catch','sizeof','alignof','decltype','noexcept','this','true','false']);
  const control=new Set(['for','if','while','switch','catch']);
  function ambiguous(i, shape) {
    const line=source.slice(0,pos(i)).split('\n').length;
    const error=new Error('Code Professional: строка фрагмента '+line+', «'+text(i)+'»: неоднозначная область имени ('+shape+').');
    error.cppScopeOffset=pos(i);
    throw error;
  }
  function rejectWatched(start,end,shape) {
    for (let i=start;i<end;i++)
      if (watched.has(text(i)) && cppNameAccess(tokens,i)==='plain') ambiguous(i,shape);
  }
  function bind(i, start, end, rename=true, scalar) {
    const name=text(i);
    for (const branch of branchEnds) {
      if (branch.start<pos(i) && pos(i)<branch.end && branch.end<pos(end) &&
          tokens.slice(start,end).some((t,j)=>t.pos>=branch.end && t.text===name && cppNameAccess(tokens,start+j)==='plain'))
        ambiguous(i,'объявление в ветке препроцессора');
    }
    if (!bindings.has(name)) bindings.set(name,[]);
    bindings.get(name).push({at:pos(i),start:pos(start),end:pos(end),rename,scalar});
  }
  function angleEnd(open,end) {
    let depth=0;
    for (let i=open;i<end;i++) {
      if (pairs.has(i)) { i=pairs.get(i); continue; }
      if (text(i)==='<') depth++;
      else if (text(i)==='>' && --depth===0) return i;
      else if ([';','?'].includes(text(i))) break;
    }
    return -1;
  }
  function segments(start,end,separators,firstOnly=false) {
    const result=[];
    let first=start, ternary=0;
    for (let i=start;i<end;i++) {
      if (pairs.has(i)) { i=pairs.get(i); continue; }
      if (text(i)==='<' && id(i-1)) {
        const close=angleEnd(i,end);
        if (close>=0 && ['(','{','::'].includes(text(close+1))) { i=close; continue; }
      }
      if (text(i)==='?') ternary++;
      if (text(i)===':' && ternary) { ternary--; continue; }
      if (separators.includes(text(i))) {
        result.push({first,end:i,separator:text(i)});
        if (firstOnly) return result;
        first=i+1;
      }
    }
    result.push({first,end});
    return result;
  }
  function declaration(start,end,scopeEnd,options={}) {
    let i=start;
    while (text(i)==='[' && text(i+1)==='[' && pairs.has(i)) i=pairs.get(i)+1;
    while (qualifiers.has(text(i))) i++;
    if (['struct','class','union','enum','using','typedef','extern'].includes(text(i))) {
      rejectWatched(i+1,end,text(i));
      return;
    }
    const deduced=text(i)==='decltype' && text(i+1)==='(' && pairs.has(i+1);
    const typeStart=i;
    const known=deduced || primitive.has(text(i)) || /^(?:u?int(?:8|16|32|64)_t|ptrdiff_t)$/.test(text(i));
    let ambiguousTemplate=false;
    if (known) {
      i=deduced?pairs.get(i+1)+1:i+1;
      while (qualifiers.has(text(i)) || /^(?:signed|unsigned|char|short|int|long|double)$/.test(text(i))) i++;
    } else {
      if (keywords.has(text(i))) return;
      if (text(i)==='::') i++;
      if (!id(i)) return;
      do {
        i++;
        if (text(i)==='<') {
          const close=angleEnd(i,end);
          if (close<0) return;
          if (i===start+1 && (watched.has(text(start)) || bindings.has(text(start)) || formalNames.has(text(start))))
            return;
          if (!tokens.slice(i+1,close).some(t=>primitive.has(t.text))) ambiguousTemplate=true;
          i=close+1;
        }
        if (text(i)!=='::' || !id(i+1)) break;
        i++;
      } while (i<end);
      while (qualifiers.has(text(i))) i++;
      if (['*','&','&&'].includes(text(i)) && !options.argument) {
        // An unknown type followed by a pointer/reference declarator can look
        // like an expression. Check the whole declarator before reporting it.
        let name=i;
        const limit=segments(i,end,[','],true)[0].end;
        while (['*','&','&&'].includes(text(name)) || qualifiers.has(text(name))) name++;
        let tail=name+1;
        while (tail<limit) {
          if (text(tail)==='[' && pairs.has(tail)) tail=pairs.get(tail)+1;
          else if (text(tail)==='__attribute__' && text(tail+1)==='(' && pairs.has(tail+1)) tail=pairs.get(tail+1)+1;
          else break;
        }
        // A control condition itself requires a brace-or-equals initializer
        // for a declaration. An init-statement before the semicolon does not.
        const initializer=(text(tail)==='=' && text(tail+1)!=='=') ||
          ((text(tail)==='{' || (!options.condition && text(tail)==='(')) && pairs.get(tail)===limit-1);
        const declarator=initializer || (!options.condition && tail===limit);
        const global=text(start)==='::' && start+2===i;
        if (name<limit && watched.has(text(name)) && declarator)
          uncertainDeclarators.push({name, operand:global?start+1:start===i-1?start:null, global});
        return;
      }
    }
    while (text(i)==='[' && text(i+1)==='[' && pairs.has(i)) i=pairs.get(i)+1;
    const names=['&','&&'].includes(text(i))?i+1:i;
    if (known && text(names)==='[' && pairs.has(names)) {
      const close=pairs.get(names);
      for (const part of segments(names+1,close,[',']))
        if (id(part.first) && part.end===part.first+1)
          bind(part.first,options.visible ?? close+1,scopeEnd);
        else rejectWatched(part.first,part.end,'структурированное объявление');
      return;
    }
    for (const part of segments(i,end,[','])) {
      let name=part.first;
      while (['*','&','&&'].includes(text(name)) || qualifiers.has(text(name))) name++;
      while (text(name)==='[' && text(name+1)==='[' && pairs.has(name)) name=pairs.get(name)+1;
      if (!id(name) || name>=part.end) {
        if (known && text(name)==='(') rejectWatched(name,part.end,'сложный декларатор');
        return;
      }
      const next=text(name+1);
      if (name+1!==part.end && !['=','[','{','('].includes(next)) return;
      if (ambiguousTemplate && (name+1===part.end || next==='(') && !options.argument) {
        if (watched.has(text(name))) ambiguous(name,'шаблонный тип или выражение');
        continue;
      }
      if (next==='(') {
        const first=text(name+2), after=text(name+3);
        const unknown=id(name+2) && !watched.has(first) && !bindings.has(first) && !formalNames.has(first)
          && !keywords.has(first);
        const possiblyType=unknown && ([')','(','::','*','&','&&'].includes(after) || id(name+3));
        if (pairs.get(name+1)===name+2 || primitive.has(first) || possiblyType) {
          if (watched.has(text(name))) ambiguous(name,'объявление функции или объекта');
          continue;
        }
      }
      const scalar=known && !deduced && name===part.first && next!=='[' ? {
        type:tokens.slice(typeStart,i).map(t=>t.text).filter(t=>!qualifiers.has(t)).join(' '),
        editableInitializer:!tokens.slice(start,i).some(t=>['const','static','constexpr','constinit','thread_local'].includes(t.text))
      } : undefined;
      bind(name,options.visible ?? name,scopeEnd,options.rename!==false,scalar);
    }
  }
  function expressions(start,end) {
    for (let i=start;i<end;i++) {
      if (text(i)!=='[' || !pairs.has(i) || id(i-1) && !keywords.has(text(i-1))) continue;
      const captureEnd=pairs.get(i);
      let head=captureEnd+1;
      if (text(head)==='<') {
        const close=angleEnd(head,end);
        if (close<0) continue;
        rejectWatched(head+1,close,'шаблонный параметр лямбды');
        head=close+1;
      }
      let argsEnd=head;
      const hasArgs=text(head)==='(' && pairs.has(head);
      if (hasArgs) argsEnd=pairs.get(head);
      let body=hasArgs?argsEnd+1:head;
      while (['mutable','constexpr','consteval','noexcept','static'].includes(text(body))) {
        if (text(body++)==='noexcept' && pairs.has(body) && text(body)==='(') body=pairs.get(body)+1;
      }
      if (text(body)==='->') {
        body++;
        while (body<end && !['{',';',')',']','='].includes(text(body))) body++;
      }
      if (text(body)!=='{' || !pairs.has(body)) continue;
      const finish=pairs.get(body);
      lambdas.push({start:pos(captureEnd),end:pos(finish)});
      for (const capture of segments(i+1,captureEnd,[','])) {
        const name=text(capture.first)==='&'?capture.first+1:capture.first;
        if (id(name) && ['=','{','('].includes(text(name+1)))
          bind(name,body+1,finish);
        else if (id(name) && text(name)!=='this') captures.add(pos(name));
        else if (!id(name) && capture.end-capture.first>1)
          rejectWatched(capture.first,capture.end,'захват лямбды');
        expressions(name+1,capture.end);
      }
      if (hasArgs)
        for (const arg of segments(head+1,argsEnd,[',']))
          declaration(arg.first,arg.end,finish,{argument:true,rename:false});
      statements(body+1,finish);
      i=finish;
    }
  }
  function statement(start,end,scopeEnd) {
    const t=text(start);
    if (t==='{' && pairs.has(start)) {
      const close=pairs.get(start);
      statements(start+1,close);
      return close+1;
    }
    let open=start+1;
    if (t==='if' && text(open)==='constexpr') open++;
    if (control.has(t) && text(open)==='(' && pairs.has(open)) {
      const close=pairs.get(open);
      let next=statement(close+1,end);
      if (t==='if' && text(next)==='else') next=statement(next+1,end);
      const header=segments(open+1,close,t==='for'?[';',':']:[';']);
      for (const part of header) {
        if (part===header[0] || t==='if' || t==='switch' || (t==='for' && part.separator===':'))
          declaration(part.first,part.end,next,{visible:part.separator===':'?close+1:undefined,
            argument:t==='catch'||part.separator===':',
            condition:['if','while','switch'].includes(t) && part.separator!==';'});
        expressions(part.first,part.end);
      }
      return next;
    }
    if (t==='do') {
      const bodyEnd=statement(start+1,end);
      if (text(bodyEnd)==='while' && pairs.has(bodyEnd+1)) {
        const close=pairs.get(bodyEnd+1);
        expressions(bodyEnd+2,close);
        return close+1+(text(close+1)===';'?1:0);
      }
      return bodyEnd;
    }
    if (t==='try' && text(start+1)==='{') return statement(start+1,end);
    if (t==='case') {
      const label=segments(start+1,end,[':', ';'],true)[0];
      if (label.separator===':') return label.end+1;
    }
    if (id(start) && text(start+1)===':') return start+2;
    let stop=start;
    while (stop<end && text(stop)!==';') {
      if (pairs.has(stop)) stop=pairs.get(stop);
      stop++;
    }
    const next=Math.min(stop+1,end);
    declaration(start,stop,scopeEnd ?? next);
    expressions(start,stop);
    return next;
  }
  function statements(start,end) {
    for (let i=start;i<end;) i=statement(i,end,end);
  }
  if (region==='body') {
    statements(0,size);
  } else {
    expressions(0,size);
    if (region==='functions') {
      const entries={};
      const helpers=parseFunctions(source,entries);
      const indices=new Map(tokens.map((token,i)=>[token.pos,i]));
      for (const fn of [...Object.values(helpers),...Object.values(entries)]) {
        const open=indices.get(fn.paramsOpen), body=indices.get(fn.bodyOpen);
        const close=pairs.get(open), finish=pairs.get(body);
        if (close===undefined || finish===undefined) continue;
        for (const arg of segments(open+1,close,[',']))
          declaration(arg.first,arg.end,finish,{argument:true,rename:false});
        statements(body+1,finish);
      }
    }
  }
  function binding(name,offset) {
    let best;
    for (const item of bindings.get(name)||[]) {
      if (item.at===offset) return item;
      if (item.start<=offset && offset<item.end && (!best || item.start>=best.start)) best=item;
    }
    return best || (formalNames.has(name)?{rename:false}:null);
  }
  // Control headers are registered after their bodies to determine their
  // lexical end. Resolve potential operands once those bindings are available.
  for (const {name,operand,global} of uncertainDeclarators) {
    if (operand!==null && ((!global && binding(text(operand),pos(operand))) || isGlobalValue(text(operand)))) continue;
    ambiguous(name,'тип или выражение');
  }
  return {
    binding,
    isValueName(name,offset) { return watched.has(name) || Boolean(binding(name,offset)); },
    inLambda(offset) { return lambdas.some(({start,end})=>start<offset && offset<end); },
    isCapture(offset) { return captures.has(offset); }
  };
}

function extractFunctionBody(code, funcName) {
  if (funcName === 'setup' || funcName === 'loop') {
    const entries = {};
    parseFunctions(code, entries);
    return entries[funcName]?.body || '';
  }
  const escaped = funcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp('void\\s+' + escaped + '\\s*\\(\\s*(?:void\\s*)?\\)\\s*\\{');
  const masked = maskNonCode(code);
  const match = masked.match(pattern);
  if (!match) return '';
  let startPos = match.index + match[0].length;
  let braceCount = 1;
  let pos = startPos;
  while (pos < code.length && braceCount > 0) {
    if (masked[pos] === '{') braceCount++;
    else if (masked[pos] === '}') braceCount--;
    pos++;
  }
  if (braceCount === 0) return code.slice(startPos, pos - 1).trim();
  return '';
}

function extractCustomFunctionBody(code, startPos) {
  const masked = maskNonCode(code);
  let braceCount = 1;
  let pos = startPos;
  while (pos < code.length && braceCount > 0) {
    if (masked[pos] === '{') braceCount++;
    else if (masked[pos] === '}') braceCount--;
    pos++;
  }
  if (braceCount === 0) return code.slice(startPos, pos - 1).trim();
  return '';
}

function extractLeadingComment(code) {
  let i = 0;
  const n = code.length;
  while (i < n && /\s/.test(code[i])) i++;
  if (i >= n) return null;
  if (code.startsWith('/*', i)) {
    const end = code.indexOf('*/', i + 2);
    const commentBody = end === -1 ? code.slice(i + 2).trim() : code.slice(i + 2, end).trim();
    return commentBody || null;
  }
  if (code.startsWith('//', i)) {
    const lines = [];
    let pos = i;
    while (pos < n) {
      const lineEnd = code.indexOf('\n', pos);
      const end = lineEnd === -1 ? n : lineEnd;
      const line = code.slice(pos, end);
      if (line.trim().startsWith('//')) {
        lines.push(line.replace(/^\s*\/\/\s*/, '').trimEnd());
        pos = end + 1;
      } else break;
    }
    const commentBody = lines.join('\n').trim();
    return commentBody || null;
  }
  return null;
}

function splitFunctionParameters(source) {
  const tokens=cppTokens(source), parts=[];
  let start=0, nesting=0, defaultValue=false;
  for (let i=0;i<tokens.length;i++) {
    const {text,pos}=tokens[i];
    if (['(','[','{'].includes(text)) nesting++;
    if ([')',']','}'].includes(text)) nesting--;
    if (nesting!==0) continue;
    if (text==='=') defaultValue=true;
    if (text==='<' && /^[A-Za-z_]\w*$/.test(tokens[i-1]?.text||'')) {
      let angle=1, inner=0, j=i+1;
      for (;j<tokens.length;j++) {
        const t=tokens[j].text;
        if (['(','[','{'].includes(t)) inner++;
        if ([')',']','}'].includes(t)) inner--;
        if (inner<0 || (!inner && ['=',';'].includes(t))) break;
        if (!inner && t==='<') angle++;
        if (!inner && t==='>' && --angle===0) break;
      }
      const next=tokens[j+1]?.text;
      const comma=tokens.slice(i+1,j).some(token=>token.text===',');
      if (angle===0 && (!defaultValue || ['(','{','::'].includes(next) || (comma && (!next || next===',')))) {
        i=j;
        continue;
      }
    }
    if (text===',') {
      parts.push(source.slice(start,pos).trim());
      start=pos+1;
      defaultValue=false;
    }
  }
  if (source.slice(start).trim()) parts.push(source.slice(start).trim());
  return parts;
}

function cppTypeAlias(declaration) {
  const masked=maskNonCode(declaration).trim();
  const using=masked.match(/^using\s+([A-Za-z_]\w*)\s*=\s*([\w\s:<>,*[\]&]+);$/);
  if (using) return {name:using[1],type:using[2].trim()};
  const typedef=masked.match(/^typedef\s+([\w\s:<>,*&]+?)\b([A-Za-z_]\w*)\s*;$/);
  return typedef && typedef[1].trim() && splitFunctionParameters(typedef[1]+typedef[2]).length===1
    ? {name:typedef[2],type:typedef[1].trim()} : null;
}

function cppSignatureKey(params,aliases=new Map()) {
  return parseFunctionParams(params).map(({type})=>{
    let result=type.trim(), depth=0;
    const removeValueQualifiers=value=>/[&*[\]()]/.test(value)?value:value.replace(/\b(?:const|volatile)\b/g,'').trim();
    result=removeValueQualifiers(result);
    while (aliases.has(result) && depth++<aliases.size) result=aliases.get(result);
    result=removeValueQualifiers(result).replace(/\s+/g,' ')
      .replace(/^signed(?: int)?$/,'int').replace(/^unsigned(?: int)?$/,'unsigned int')
      .replace(/^(short|long|long long) int$/,'$1').replace(/^boolean$/,'bool').replace(/^byte$/,'uint8_t');
    return result.replace(/\s+/g,'');
  }).join(',');
}

function parseFunctionParams(paramsStr) {
  if (!paramsStr || !paramsStr.trim() || paramsStr.trim() === 'void') return [];
  // Split only outside nested calls, templates, braces and quoted values.
  const params = [];
  splitFunctionParameters(paramsStr).forEach((part, index) => {
    let param = part.trim();
    if (!param) return;
    const defaultPos = findParameterDefault(param);
    if (defaultPos !== -1) param = param.slice(0, defaultPos).trim();
    const arrayMatch = param.match(/(\[[^\]]*\])\s*$/);
    const arraySuffix = arrayMatch ? arrayMatch[1] : '';
    if (arrayMatch) param = param.slice(0, arrayMatch.index).trimEnd();
    const pointer=param.match(/\(\s*([*&]+)\s*([A-Za-z_]\w*)\s*\)/);
    if (pointer) {
      params.push({type:param.replace(pointer[0],'('+pointer[1]+')')+arraySuffix,name:pointer[2]});
      return;
    }
    const nameMatch=param.match(/\b([A-Za-z_]\w*)\s*$/);
    const prefix=nameMatch?param.slice(0,nameMatch.index).trim():'';
    const unnamed=!prefix || /::$/.test(prefix) || /^(?:(?:const|volatile)\s*)+$/.test(prefix) ||
      /^(?:const|volatile|unsigned|signed|short|long|int|char|double|bool)(?:\s+(?:const|volatile|unsigned|signed|short|long|int|char|double|bool))*$/.test(param) ||
      /^(?:const|volatile)$/.test(nameMatch?.[1]||'');
    params.push({type:(unnamed?param:prefix)+arraySuffix,name:unnamed?'_arg'+(index+1):nameMatch[1]});
  });
  return params;
}

function findParameterDefault(text) {
  let paren = 0, brace = 0, bracket = 0, inString = null, escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inString = ch; continue; }
    if (ch === '(') paren++; else if (ch === ')') paren--;
    else if (ch === '{') brace++; else if (ch === '}') brace--;
    else if (ch === '[') bracket++; else if (ch === ']') bracket--;
    else if (ch === '=' && paren === 0 && brace === 0 && bracket === 0) return i;
  }
  return -1;
}

function parseFunctions(code, entries = {}) {
  const masked = maskNonCode(code);
  // Preprocessor directives are not function declarations.
  const structural = code.includes('#')?maskCppDirectives(masked,cppDirectives(code)):masked;
  const functions = {};
  let segmentStart = 0;
  const firstSystemFunc = structural.search(/\bvoid\s+(?:setup|loop)\s*\(/);
  let depth = 0;
  let i = 0;
  while (i < structural.length) {
    const ch = structural[i];
    if (ch === '{' && depth === 0) {
      const declaration = structural.slice(segmentStart, i);
      const m = declaration.match(/^\s*([\s\S]*?)\b([A-Za-z_]\w*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(?:noexcept\s*)?$/);
      if (m) {
        const returnType = m[1].trim().replace(/\s+/g, ' ');
        const name = m[2];
        if (returnType && /^[A-Za-z_][\w\s:<>,*&]*$/.test(returnType) &&
            !/\b(?:if|for|while|switch|else|return|new)\b/.test(returnType)) {
          let nesting = 1, j = i + 1;
          while (j < structural.length && nesting) {
            if (structural[j] === '{') nesting++;
            else if (structural[j] === '}') nesting--;
            j++;
          }
          if (nesting) break;
          const open = declaration.indexOf('(', m[1].length + name.length);
          const signatureParams = code.slice(segmentStart + open + 1, segmentStart + open + 1 + m[3].length).trim();
          const info = {
            name,
            return_type: returnType,
            params: signatureParams,
            parsed_params: parseFunctionParams(signatureParams),
            suffix: /\bnoexcept\s*$/.test(declaration) ? ' noexcept' : '',
            body: code.slice(i + 1, j - 1).trim(),
            paramsOpen: segmentStart + open,
            bodyOpen: i,
            location: firstSystemFunc < 0 || segmentStart < firstSystemFunc ? 'до setup/loop' : 'после loop',
            start: segmentStart + declaration.search(/\S/),
            end: j
          };
          if ((name === 'setup' || name === 'loop') && returnType === 'void' && /^(?:void)?$/.test(m[3].trim())) {
            if (!entries[name]) entries[name] = info;
          } else {
            let key = name, idx = 2;
            while (Object.prototype.hasOwnProperty.call(functions, key)) key = name + '#' + idx++;
            functions[key] = info;
          }
          // Never parse declarations within a function as separate globals.
          i = j;
          segmentStart = i;
          continue;
        }
      }
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) segmentStart = i + 1;
    } else if (ch === ';' && depth === 0) segmentStart = i + 1;
    i++;
  }
  return functions;
}

function splitTopLevel(text, delimiter) {
  const parts = [];
  let buf = [];
  let paren = 0, bracket = 0, brace = 0;
  let inString = false, stringChar = '', escape = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      buf.push(ch);
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === stringChar) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      stringChar = ch;
      buf.push(ch);
      continue;
    }
    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(paren - 1, 0);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(bracket - 1, 0);
    else if (ch === '{') brace++;
    else if (ch === '}') brace = Math.max(brace - 1, 0);
    if (ch === delimiter && paren === 0 && bracket === 0 && brace === 0) {
      const part = buf.join('').trim();
      if (part) parts.push(part);
      buf = [];
    } else buf.push(ch);
  }
  const tail = buf.join('').trim();
  if (tail) parts.push(tail);
  return parts;
}

function splitInitializer(decl) {
  let paren = 0, bracket = 0, brace = 0;
  let inString = false, stringChar = '', escape = false;
  for (let idx = 0; idx < decl.length; idx++) {
    const ch = decl[idx];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === stringChar) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      stringChar = ch;
      continue;
    }
    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(paren - 1, 0);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(bracket - 1, 0);
    else if (ch === '{') brace++;
    else if (ch === '}') brace = Math.max(brace - 1, 0);
    if (ch === '=' && paren === 0 && bracket === 0 && brace === 0) {
      const namePart = decl.slice(0, idx).trim();
      const valuePart = decl.slice(idx + 1).trim();
      return [namePart, valuePart || null];
    }
  }
  return [decl.trim(), null];
}

function splitStatements(text) {
  const statements = [];
  let buf = [];
  let paren = 0, bracket = 0, brace = 0;
  let inString = false, stringChar = '', escape = false;
  let startIdx = 0;
  for (let idx = 0; idx < text.length; idx++) {
    const ch = text[idx];
    if (inString) {
      buf.push(ch);
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === stringChar) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      stringChar = ch;
      buf.push(ch);
      continue;
    }
    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(paren - 1, 0);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(bracket - 1, 0);
    else if (ch === '{') brace++;
    else if (ch === '}') brace = Math.max(brace - 1, 0);
    if (ch === ';' && paren === 0 && bracket === 0 && brace === 0) {
      const statement = buf.join('').trim();
      if (statement) statements.push([statement, startIdx]);
      buf = [];
      startIdx = idx + 1;
    } else buf.push(ch);
  }
  return statements;
}

function parseGlobalSection(section) {
  const directives=cppDirectives(section);
  const globalIncludes=directives.filter(d=>d.depth===0 && d.kind==='include')
    .map(d=>d.raw.replace(/^#[ \t]*include\b/,'#include'));

  function inferDefineType(value) {
    if (!value) return 'String';
    const s = value.trim();
    if (/^"(?:[^"\\]|\\.)*"$/.test(s) || /^'(?:[^'\\]|\\.)*'$/.test(s)) return 'String';
    if (/^(true|false)$/i.test(s)) return 'boolean';
    if (/^[+-]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+)[uUlL]*$/.test(s)) return 'long';
    if (/^[+-]?(?:(?:[0-9]+\.[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|[0-9]+[eE][+-]?[0-9]+)[fF]?$/.test(s)) return 'float';
    return 'String'; // macro expression / symbolic constant is not a numeric default
  }

  // Parameter metadata in the trailing role comment:
  // float value = 1.0f; // par: Русское название | description: Подробное пояснение
  // For radio parameters, choices and description may appear in either order.
  function parameterMetadata(line) {
    const match = String(line || '').match(/^\/\/\s*(?:par|parameter)\b\s*(?::|[-–—])\s*(.*)$/i);
    if (!match) return {alias:'', description:'', choices:null};
    const fragments = match[1].split(/\s*\|\s*(?=(?:choices|description)\s*:)/i);
    const alias = fragments.shift().trim();
    let description = '';
    let choices = null;
    for (const fragment of fragments) {
      const meta = fragment.match(/^\s*(choices|description)\s*:\s*([\s\S]*)$/i);
      if (!meta) continue;
      if (meta[1].toLowerCase() === 'description') {
        description = meta[2].trim();
      } else {
        const entries = meta[2].split(';').map(x => x.trim()).filter(Boolean);
        if (entries.length < 2) throw new Error('Список choices должен содержать минимум два варианта.');
        choices = entries.map(entry => {
          const pair = entry.match(/^([^=]+)=(.+)$/);
          if (!pair) throw new Error('Неверный вариант choices: ' + entry + '. Используйте значение=Подпись.');
          return {value:pair[1].trim(), label:pair[2].trim()};
        });
      }
    }
    return {alias, description, choices};
  }
  function parameterChoices(line) {
    return parameterMetadata(line).choices;
  }
  function parameterDescription(line) {
    return parameterMetadata(line).description;
  }
  function roleLabel(line, role) {
    if (role === 'parameter') return parameterMetadata(line).alias;
    const token = role === 'input' ? '(?:in|input)' : role === 'output' ? '(?:out|output)' : null;
    if (!token) return '';
    const match = line.match(new RegExp('^\\/\\/\\s*' + token + '\\b\\s*(?::|[-–—])\\s*(.+)$', 'i'));
    const candidate = match ? match[1].trim() : '';
    return /^[A-Za-z_][A-Za-z_0-9]*$/.test(candidate) ? candidate : '';
  }

  const defines = [];
  for (const directive of directives) {
    if (directive.kind!=='define' || directive.depth!==0) continue;
    const macro=cppMacroDefinition(directive.raw);
    if (!macro) continue;
    const {name,parameters,value}=macro;
    // Only a real trailing line comment can declare converter metadata.
    let annotation;
    maskComments(directive.source,index=>{ if (annotation===undefined) annotation=index; });
    const line=annotation===undefined?'':directive.source.slice(annotation);
    const role=/^\/\/\s*(?:par|parameter)\b/i.test(line)?'parameter':'global';
    const storedValue=parameters ? directive.raw.replace(/^#[ \t]*define[ \t]+\w+/,'').trim() : value;
    defines.push({name,value:storedValue,role,type:inferDefineType(storedValue),alias:roleLabel(line,role)||name,
      raw:directive.raw,choices:role==='parameter'?parameterChoices(line):null,
      description:role==='parameter'?parameterDescription(line):'',position:directive.position});
  }

  const variables = {};
  const extraDeclarations = [];
  const staticDeclarations = [];
  // Preserve declaration order independently from the editable variables map.
  // Each entry identifies a parsed item without duplicating its editable value.
  const declarationOrder = [];

  function normalizeType(typeName) {
    return typeName.trim().replace(/\s+/g, ' ');
  }

  const lineComments = new Map();
  const maskedSection=maskCppDirectives(maskComments(section, position => {
    const newline = section.indexOf('\n', position);
    const end = newline === -1 ? section.length : newline;
    lineComments.set(end, section.slice(position, end));
  }),directives);

  for (const [statement, startIdx] of splitStatements(maskedSection)) {
    const stmt = statement.trim();
    if (!stmt || stmt.startsWith('#')) continue;
    const anchorIdx = maskedSection.indexOf(statement, startIdx);
    // Прототипы функций и объявления объектов вида Type Name(args);
    // Раньше мы их просто пропускали, теперь сохраняем как extra_declarations,
    // чтобы, например, строки вида "U8G2_ST7920_128X64_1_HW_SPI u8g2(...);" попадали в блок declare.
    if (/\w+\s*\([\s\S]*\)\s*(?:noexcept\s*)?$/.test(stmt) && findParameterDefault(stmt) === -1) {
      const index = extraDeclarations.push(stmt + ';') - 1;
      declarationOrder.push({kind:'extra', index, position:anchorIdx});
      continue;
    }

    // A role marker must start the actual line comment on the declaration's line.
    let lineEnd = section.indexOf('\n', anchorIdx);
    if (lineEnd === -1) lineEnd = section.length;
    const lineText = lineComments.get(lineEnd) || '';

    // Автоопределение роли переменной по комментарию на той же строке:
    // // in, // out, // par
    let role = 'variable';
    if (/^\/\/\s*(?:in|input)(?=\s*([:\-–—]|$))/i.test(lineText)) role = 'input';
    else if (/^\/\/\s*(?:out|output)(?=\s*([:\-–—]|$))/i.test(lineText)) role = 'output';
    else if (/^\/\/\s*(?:par|parameter)(?=\s*([:\-–—]|$))/i.test(lineText)) role = 'parameter';

    const qualifiers = stmt.match(/^\s*((?:(?:static|const|volatile)\s+)+)/);
    let qualifierText = qualifiers ? qualifiers[1].trim().replace(/\s+/g, ' ') + ' ' : '';
    const stmtNoQual = qualifiers ? stmt.slice(qualifiers[0].length) : stmt;
    const isStatic = /^\s*static\b/.test(stmt);

    const primitiveMatch = stmtNoQual.match(PRIMITIVE_TYPE_REGEX);
    if (primitiveMatch) {
      const varType = normalizeType(primitiveMatch[1]);
      let decls = primitiveMatch[2].trim();
      // C++ allows qualifiers after the type: `int volatile flag;`, `unsigned long const N = 5;`.
      // They apply to every declarator of the list and must not be lost (a lost `volatile`
      // lets the compiler cache an ISR-shared flag), so move them into the qualifier prefix.
      const trailing = decls.match(/^((?:(?:const|volatile)\s+)+)/);
      if (trailing) {
        const merged = [];
        for (const word of (qualifierText + trailing[1]).trim().split(/\s+/))
          if (!merged.includes(word)) merged.push(word);
        qualifierText = merged.join(' ') + ' ';
        decls = decls.slice(trailing[0].length).trim();
      }
      // A C array must remain a global C declaration. It cannot be converted
      // to a FLProg scalar variable or its [size] and initializer are lost.
      // Keep the legacy static_declarations field for saved-project compatibility;
      // it now also carries non-static C arrays.
      splitFunctionParameters(decls).forEach(decl => {
        const one = (decl || '').trim();
        if (!one) return;
        const [namePart, valuePart] = splitInitializer(one);
        if (isStatic || /\[[^\]]*\]/.test(namePart) || /^[A-Za-z_]\w*\s*\{/.test(namePart)) {
          const index = staticDeclarations.push(qualifierText + varType + ' ' + one + ';') - 1;
          declarationOrder.push({kind:'static', index, position:anchorIdx});
          return;
        }
        const nameMatch = namePart.match(/[A-Za-z_][A-Za-z0-9_]*/g);
        const varName = nameMatch ? nameMatch[nameMatch.length - 1] : null;
        if (!varName) return;
        declarationOrder.push({kind:'variable', name:varName, position:anchorIdx});
        variables[varName] = {
          type: varType,
          default: valuePart,
          role,
          qualifiers: qualifierText.trim(),
          alias: roleLabel(lineText, role) || varName,
          choices: role === 'parameter' ? parameterChoices(lineText) : null,
          description: role === 'parameter' ? parameterDescription(lineText) : '',
          position: anchorIdx
        };
      });
      continue;
    }
    // A template argument list may contain commas and spaces: `std::array<int, 3> arr;`,
    // `std::map<int, String> m;`. Without allowing them such an object was dropped silently.
    if (/^[A-Za-z_][A-Za-z0-9_:]*(?:\s*<[^;{}]*>)?\s+.+$/s.test(stmt)) {
      const index = extraDeclarations.push(stmt + ';') - 1;
      declarationOrder.push({kind:'extra', index, position:anchorIdx});
    }
  }

  return [variables, globalIncludes, defines, extraDeclarations, staticDeclarations, declarationOrder];
}

function parseArduinoCode(code) {
  const leadingComment = extractLeadingComment(code);
  const entries = {};
  const functions = parseFunctions(code, entries);
  let declarationsOnly = code;
  // Keep all top-level declarations, including those between and after Arduino's entry points.
  for (const {start,end} of [...Object.values(functions),...Object.values(entries)]) {
    declarationsOnly = declarationsOnly.slice(0, start) +
      declarationsOnly.slice(start, end).replace(/[^\n]/g, ' ') +
      declarationsOnly.slice(end);
  }
  const [variables, globalIncludes, defines, extraDeclarations, staticDeclarations, declarationOrder] =
    parseGlobalSection(declarationsOnly);
  const firstEntry=Math.min(code.length,...Object.values(entries).map(info=>info.start));
  return {
    leading_comment: leadingComment,
    variables,
    functions,
    entry_points: Object.keys(entries),
    global_section_raw: code.slice(0,firstEntry).trim(),
    global_declarations_raw: declarationsOnly,
    global_includes: globalIncludes,
    defines,
    extra_declarations: extraDeclarations,
    static_declarations: staticDeclarations,
    declaration_order: declarationOrder
  };
}

// Для GitHub Pages / standalone
if (typeof window !== 'undefined') {
  window.parseArduinoCode = parseArduinoCode;
  window.extractFunctionBody = extractFunctionBody;
}
