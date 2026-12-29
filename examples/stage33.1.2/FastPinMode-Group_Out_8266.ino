// Реконструкция из UBI/UBL
// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».
// Условия генерации не вычислены. Условные фрагменты сохранены отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «1165» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «2» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «3» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «4» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «5» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «6» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «7» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «8» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «9» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «10» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Фрагмент UBI 1165» (declare/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «2» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «3» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «4» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «5» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «6» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «7» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «8» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «9» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «10» (declare/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Фрагмент UBI 1891» (declare/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
bool x; // in: 
byte ubi_parameter_2 = 0; // par: Режим работы_пинов | description: Режим 0 — двухтактный (push-pull), обычный Внутри ноги два транзистора: верхний к 3.3 В и нижний к GND. Работает всегда ровно один. пишем 1 → нога жёстко подключена к 3.3 В пишем 0 → нога жёстко подключена к GND Оба уровня «сильные», фронт быстрый, ничего внешнего не нужно. Это режим по умолчанию для 99 % задач: светодиод через резистор, база транзистора/затвор MOSFET, вход другой микросхемы, зуммер, оптопара. Режим 1 — open-drain (открытый сток) Верхнего транзистора нет (точнее, он всегда выключен). Работает только нижний. пишем 0 → нога жёстко тянется к GND (как обычно) пишем 1 → транзистор закрывается и нога отпускается (Hi-Z, «висит») Сама нога высокий уровень не создаёт. Высокий делает резистор. Режим 2 — open-drain + внутренняя подтяжка То же самое, что режим 1, но резистор ставить не надо — включается внутренний слабый резистор к 3.3 В. пишем 0 → жёстко GND пишем 1 → слабо подтягивается к 3.3 В Плюс: ноль внешних деталей. Минус: подтяжка слабая (десятки кОм), поэтому фронт вверх медленный — RC с ёмкостью провода. Грубая оценка: 50 кОм × 100 пФ ≈ 5 мкс на подъём. Для короткого провода и медленного сигнала — нормально. Для длинной линии или быстрого сигнала — ставьте внешний 4.7–10 кОм и режим 1. Удобно, чтобы быстро проверить схему на столе, не распаивая резистор.
bool ubi_parameter_3 = false; // par: Добавить пин_2
bool ubi_parameter_4 = false; // par: Добавить пин_3
bool ubi_parameter_5 = false; // par: Добавить пин_4
bool ubi_parameter_6 = false; // par: Добавить пин_5
bool ubi_parameter_7 = false; // par: Добавить пин_6
bool ubi_parameter_8 = false; // par: Добавить пин_7
bool ubi_parameter_9 = false; // par: Добавить пин_8
bool ubi_parameter_10 = false; // par: Добавить пин_9
bool ubi_parameter_11 = false; // par: Добавить пин_10
// FLProg · Фрагмент UBI 1165 · см. «Код и условия»
// FLProg · 2 · _2 · true · см. «Код и условия»
// FLProg · 3 · _3 · true · см. «Код и условия»
// FLProg · 4 · _4 · true · см. «Код и условия»
// FLProg · 5 · _5 · true · см. «Код и условия»
// FLProg · 6 · _6 · true · см. «Код и условия»
// FLProg · 7 · _7 · true · см. «Код и условия»
// FLProg · 8 · _8 · true · см. «Код и условия»
// FLProg · 9 · _9 · true · см. «Код и условия»
// FLProg · 10 · _10 · true · см. «Код и условия»
// FLProg · Фрагмент UBI 1891 · см. «Код и условия»
void setup() {
for (uint8_t i=0;i<sizeof(ubi_uuid_1071_p);i++) ubi_uuid_1071_grp.add(ubi_uuid_1071_p[i], ubi_parameter_2);

}
void loop() {
ubi_uuid_1071_grp.setLevel(x);

}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"_2","scope":"instance","parts":[{"parameter":"ubi_parameter_3","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"_3","scope":"instance","parts":[{"parameter":"ubi_parameter_4","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"_4","scope":"instance","parts":[{"parameter":"ubi_parameter_5","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"_5","scope":"instance","parts":[{"parameter":"ubi_parameter_6","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"_6","scope":"instance","parts":[{"parameter":"ubi_parameter_7","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"_7","scope":"instance","parts":[{"parameter":"ubi_parameter_8","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"_8","scope":"instance","parts":[{"parameter":"ubi_parameter_9","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"_9","scope":"instance","parts":[{"parameter":"ubi_parameter_10","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"_10","scope":"instance","parts":[{"parameter":"ubi_parameter_11","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true}],"visibility":[],"parameters":{"ubi_parameter_2":{"type":"byte","fields":{"scope":"instance","species":"radio","choices":[{"value":"0","label":"двухтактный (push-pull)"},{"value":"1","label":"open-drain, нужна ВНЕШНЯЯ подтяжка"},{"value":"2","label":"open-drain + внутренняя подтяжка"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_3":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"ubi_parameter_4":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"ubi_parameter_5":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"ubi_parameter_6":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"ubi_parameter_7":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"ubi_parameter_8":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"ubi_parameter_9":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"ubi_parameter_10":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"ubi_parameter_11":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}}},"codeParts":[],"checksum":"2d96afeb"}
