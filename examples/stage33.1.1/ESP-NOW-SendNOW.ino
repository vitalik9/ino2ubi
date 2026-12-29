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
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
bool Send; // in: SND
bool Data_bool; // in: IN
byte Data_byte; // in: IN
char Data_char; // in: IN
int Data_int; // in: IN
long Data_long; // in: IN
unsigned long Data_ulong; // in: IN
float Data_float; // in: IN
String Data_string; // in: IN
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
