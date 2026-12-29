// Реконструкция из UBI/UBL
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Переменные экземпляра RecNOW» (declare/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Инициализация стека ESP-NOW в RecNOW» (setup/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Инициализация фильтра MAC RecNOW» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Чтение реального MAC устройства» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Обслуживание стека и регистрация пира RecNOW» (loop/insert) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Обновление своего MAC в цикле» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Атомарное извлечение пакета из очереди RX» (loop/insert) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Распаковка bool» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Распаковка byte» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Распаковка char» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Распаковка int» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Распаковка long» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Распаковка ulong» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Распаковка float» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Распаковка string» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Обновление диагностики MAC, RSSI и PacketID» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Освобождение слота и завершение приёма» (loop/insert) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Обновление выхода Online по таймауту» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
bool NewData; // out: NEW
bool ubi_output_2; // out: OUT
byte byte; // out: OUT
char ubi_output_4; // out: OUT
int ubi_output_5; // out: OUT
long ubi_output_6; // out: OUT
unsigned long ulong; // out: OUT
float ubi_output_8; // out: OUT
String string; // out: OUT
bool Online; // out: ONL
String SenderMAC; // out: MAC
int RSSI; // out: RSSI
byte RxPacketID; // out: ID
String OwnMAC; // out: MY_MAC
bool ubi_parameter_15 = false; // par: Фильтр по MAC | description: Принимать пакеты только от заданного MAC.
String ubi_parameter_16 = "AA:BB:CC:DD:EE:FF"; // par: MAC отправителя | description: MAC отправителя (XX:XX:XX:XX:XX:XX).
byte ubi_parameter_17 = 1; // par: ID пакета (Rec) | description: Идентификатор принимаемого потока данных (0..255).
String ubi_parameter_18 = "float"; // par: Тип данных (Rec) | description: Тип принимаемых данных.
bool ubi_parameter_19 = true; // par: Фильтр дубликатов | description: Отсекает повторные дубликаты кадров SeqNum.
bool ubi_parameter_20 = false; // par: Контроль связи (Online) | description: Добавляет выход ONL (true пока пакеты приходят чаще заданного таймаута).
long ubi_parameter_21 = 10000; // par: Таймаут связи (мс) | description: Время в мс без пакетов до сброса выхода ONL в false.
bool ubi_parameter_22 = false; // par: Выводить MAC и RSSI | description: Показывает выходы SenderMAC, RSSI и PacketID.
bool ubi_parameter_23 = false; // par: Показать свой MAC | description: Показывает выход MY_MAC.
void setup() {

}
void loop() {

}
