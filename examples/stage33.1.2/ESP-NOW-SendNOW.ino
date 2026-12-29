// Реконструкция из UBI/UBL
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка bool» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка byte» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка char» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка int» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка long» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка ulong» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка float» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка string» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Проверка фронта SND» восстановлен не полностью. Исходные теги доступны при нативном экспорте.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Регистрация пира SendNOW» (setup/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Подготовка пакета SendNOW» (loop/insert) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка bool» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка byte» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка char» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка int» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка long» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка ulong» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка float» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Упаковка string» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Инициализация флага триггера» (loop/insert) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Проверка фронта SND» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Проверка изменения IN» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Постановка пакета в очередь TX» (loop/insert) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
bool Send; // in: SND | visible: ubi_parameter_14 != "CHANGE"
bool Data_bool; // in: IN | visible: ubi_parameter_15 == "bool"
byte Data_byte; // in: IN | visible: ubi_parameter_15 == "byte"
char Data_char; // in: IN | visible: ubi_parameter_15 == "char"
int Data_int; // in: IN | visible: ubi_parameter_15 == "int"
long Data_long; // in: IN | visible: ubi_parameter_15 == "long"
unsigned long Data_ulong; // in: IN | visible: ubi_parameter_15 == "ulong"
float Data_float; // in: IN | visible: ubi_parameter_15 == "float"
String Data_string; // in: IN | visible: ubi_parameter_15 == "string"
bool Done; // out: DN
bool Success; // out: OK
String ubi_parameter_12 = "FF:FF:FF:FF:FF:FF"; // par: MAC получателя | description: MAC приёмника (XX:XX:XX:XX:XX:XX) или FF:FF:FF:FF:FF:FF.
byte ubi_parameter_13 = 1; // par: ID пакета (Send) | description: Идентификатор потока данных (0..255).
String ubi_parameter_14 = "EDGE"; // par: Триггер отправки | description: Условие запуска передачи пакета.
String ubi_parameter_15 = "float"; // par: Тип данных (Send) | description: Тип передаваемых данных.
byte ubi_parameter_16 = 3; // par: Повторы при ошибке | description: Повторы при отсутствии ACK (0..10).
uint8_t peerMac[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
bool peerValid = false;
bool peerAdded = false;
uint8_t peerLastChan = 255;
bool prevSend = false;
bool hasPrevVal = false;
uint8_t txSeq = 0;
uint8_t instDone = 0;
uint8_t instOk = 0;
espnow_msg_t txMsg;
espnow_msg_t prevMsg;

void espnow_ensurePeer() {
  if (!peerValid) return;
  if (!espnow_inited) espnow_initStack();
  uint8_t activeChan = ubi_parameter_1;
  if (WiFi.status() == WL_CONNECTED) activeChan = (uint8_t)WiFi.channel();
  if (peerAdded && peerLastChan == activeChan) return;
  if (esp_now_is_peer_exist(peerMac)) esp_now_del_peer(peerMac);
  if (espnow_addPeerCfg(peerMac, activeChan)) {
    peerAdded = true;
    peerLastChan = activeChan;
  }
}

void setup() {

}
void loop() {

}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"Тип данных: bool","scope":"instance","parts":[{"parameter":"ubi_parameter_15","operator":"==","value":"bool","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Тип данных: byte","scope":"instance","parts":[{"parameter":"ubi_parameter_15","operator":"==","value":"byte","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Тип данных: char","scope":"instance","parts":[{"parameter":"ubi_parameter_15","operator":"==","value":"char","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Тип данных: int","scope":"instance","parts":[{"parameter":"ubi_parameter_15","operator":"==","value":"int","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Тип данных: long","scope":"instance","parts":[{"parameter":"ubi_parameter_15","operator":"==","value":"long","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Тип данных: ulong","scope":"instance","parts":[{"parameter":"ubi_parameter_15","operator":"==","value":"ulong","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Тип данных: float","scope":"instance","parts":[{"parameter":"ubi_parameter_15","operator":"==","value":"float","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Тип данных: string","scope":"instance","parts":[{"parameter":"ubi_parameter_15","operator":"==","value":"string","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Нужен вход SND","scope":"instance","parts":[{"parameter":"ubi_parameter_14","operator":"!=","value":"CHANGE","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Триггер по изменению","scope":"instance","parts":[{"parameter":"ubi_parameter_14","operator":"!=","value":"EDGE","not":false,"nativeValueType":"StringDataType"}],"fromIno":true}],"visibility":[{"name":"Send","role":"input","type":"bool","condition":"Нужен вход SND","conditionType":"true","visible":"ubi_parameter_14 != \"CHANGE\""},{"name":"Data_bool","role":"input","type":"bool","condition":"Тип данных: bool","conditionType":"true","visible":"ubi_parameter_15 == \"bool\""},{"name":"Data_byte","role":"input","type":"byte","condition":"Тип данных: byte","conditionType":"true","visible":"ubi_parameter_15 == \"byte\""},{"name":"Data_char","role":"input","type":"char","condition":"Тип данных: char","conditionType":"true","visible":"ubi_parameter_15 == \"char\""},{"name":"Data_int","role":"input","type":"int","condition":"Тип данных: int","conditionType":"true","visible":"ubi_parameter_15 == \"int\""},{"name":"Data_long","role":"input","type":"long","condition":"Тип данных: long","conditionType":"true","visible":"ubi_parameter_15 == \"long\""},{"name":"Data_ulong","role":"input","type":"unsigned long","condition":"Тип данных: ulong","conditionType":"true","visible":"ubi_parameter_15 == \"ulong\""},{"name":"Data_float","role":"input","type":"float","condition":"Тип данных: float","conditionType":"true","visible":"ubi_parameter_15 == \"float\""},{"name":"Data_string","role":"input","type":"String","condition":"Тип данных: string","conditionType":"true","visible":"ubi_parameter_15 == \"string\""}],"parameters":{"ubi_parameter_12":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_13":{"type":"byte","fields":{"scope":"instance","species":"input","minimumValue":"0","maximumValue":"255","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_14":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"EDGE","label":"По фронту SND"},{"value":"CHANGE","label":"По изменению IN"},{"value":"BOTH","label":"По фронту SND и изменению IN"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_15":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"bool","label":"Boolean (bool)"},{"value":"byte","label":"Byte (byte)"},{"value":"char","label":"Char (char)"},{"value":"int","label":"Integer (int)"},{"value":"long","label":"Long (long)"},{"value":"ulong","label":"Unsigned Long (ulong)"},{"value":"float","label":"Float (float)"},{"value":"string","label":"String (string)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_16":{"type":"byte","fields":{"scope":"instance","species":"input","minimumValue":"0","maximumValue":"10","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}}},"codeParts":[],"checksum":"8986c17e"}
