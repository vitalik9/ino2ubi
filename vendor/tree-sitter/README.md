# Локальный Tree-sitter

`tree-sitter.js` и основной WASM взяты из `web-tree-sitter` 0.22.6 (MIT). Грамматика C++ взята из `tree-sitter-wasms` 0.1.13 (пакет Unlicense, грамматика `tree-sitter-cpp` распространяется по MIT). Эти же версии используются тестами.

`wasm-data.js` содержит исходные WASM-байты, закодированные Base64 без gzip. Браузер декодирует их и передаёт Tree-sitter как массивы байтов. Для работы из `file://` не нужны `DecompressionStream`, сервер или сеть. Требуется WebAssembly.
