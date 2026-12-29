// Реконструкция из UBI/UBL
// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «320» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «452» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Фрагмент UBI 187» (setup/start) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Фрагмент UBI 320» (setup/start) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Фрагмент UBI 452» (loop/insert) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
String ubi_parameter_2 = "0"; // par: Подтяжка пина
byte ubi_parameter_3 = 10; // par: Антидребезг | description: Коэфициент - нужно умножить на 4 будет в мс
bool ubi_uuid_157_in;

#define ubi_read_x() (ubi_uuid_157_in) // out: x | FLProg: выражение при чтении
void setup() {
// FLProg · Фрагмент UBI 320 · см. «Код и условия»
}
void loop() {
// FLProg · Фрагмент UBI 452 · см. «Код и условия»
}

// INO2UBI_NATIVE_OUTPUTS_V1 {"bindings":[{"key":559,"sixxId":"302","name":"x","accessor":"ubi_read_x","expression":"ubi_uuid_157_in","nativeExpression":"_in⟦instance-uuid SIXX 315⟧","status":"active","conditionType":"none","line":"#define ubi_read_x() (ubi_uuid_157_in) // out: x | FLProg: выражение при чтении"}],"contacts":{"x":{"role":"output","type":"bool","alias":"","conditionType":"none"}},"conditions":[],"issues":[]}
