// Реконструкция INO по выбранным нативным условиям FLProg
#include "ArduinoHA.h"
String ubi_parameter_1 = "Мой девайс"; // par: Имя девайса | description: Имя устройства в Home Assistant (допускается кириллица и пробелы).
String ubi_parameter_2 = "ABC-123"; // par: Модель | description: Название модели устройства (допускается кириллица и пробелы).
String ubi_parameter_3 = "FLProg"; // par: Компания | description: Производитель устройства (допускается кириллица и пробелы).
String ubi_parameter_4 = "1.0.0"; // par: Версия прошивки | description: Версия ПО устройства в карточке Home Assistant.
String ubi_parameter_5 = "MyDevice"; // par: Mqtt ID девайса | description: Уникальный идентификатор устройства (латиница без пробелов). Если менее 3 символов — используется MAC адрес.
String ubi_parameter_6 = "192.168.1.100"; // par: Mqtt IP брокера | description: IP адрес или имя хоста MQTT сервера (Mosquitto).
long ubi_parameter_7 = 1884; // par: Mqtt Порт брокера | description: TCP-порт MQTT брокера Mosquitto (1883 — стандартный, используется вызов без порта; другое значение — с указанием порта).
String ubi_parameter_8 = "username"; // par: Mqtt Login брокера | description: Логин для входа на MQTT брокер (Mosquitto).
String ubi_parameter_9 = "password"; // par: Mqtt Password брокера | description: Пароль для входа на MQTT брокер (Mosquitto).
String ubi_parameter_10 = "homeassistant"; // par: Mqtt prefix discovery topic | description: Префикс топика автообнаружения Home Assistant (оставьте homeassistant, если сомневаетесь).
String ubi_parameter_11 = "aha"; // par: Mqtt prefix data topic | description: Префикс топиков данных ArduinoHA (оставьте aha, если сомневаетесь).
int ubi_parameter_12 = 15; // par: Интервал Keep-Alive (сек) | description: Период проверки связи с MQTT брокером в секундах (15 — стандартный).
bool ubi_parameter_13 = true; // par: Расширенные Unique ID | description: Добавлять ID устройства к ID каждой сущности (рекомендуется для избежания конфликтов в HA).
String ubi_parameter_14 = ""; // par: URL настроек устройства | description: Ссылка на веб-интерфейс в карточке HA (оставьте пустым для автоподстановки http://<IP>, или укажите свой URL / 'none' для отключения).
bool Reconnect; // in: Reconnect
bool Connected; // out: Connected

#ifdef ESP32
  #include <WiFi.h>
#elif defined(ESP8266)
  #include <ESP8266WiFi.h>
#else
  #error "Ошибка: блок ArduinoHA поддерживает контроллеры ESP8266, ESP32, ESP32-S2, ESP32-S3, ESP32-C2, ESP32-C6!"
#endif

WiFiClient client;
HADevice device;
HAMqtt mqtt(client, device);
String myDeviceID = ubi_parameter_5;
char configUrl[64];

bool _reconnPrev = false;

void setup() {
if (myDeviceID.length() < 3) {
    device.setUniqueId(FLPROG_WIFI_INTERFACE1.mac(), 6);
} else {
    device.setUniqueId((const uint8_t*)myDeviceID.c_str(), myDeviceID.length());
}
device.setName(ubi_parameter_1);
device.setSoftwareVersion(ubi_parameter_4);
device.setManufacturer(ubi_parameter_3);
device.setModel(ubi_parameter_2);

IPAddress ip = FLPROG_WIFI_INTERFACE1.localIP();
snprintf(configUrl, sizeof(configUrl), "http://%d.%d.%d.%d", ip[0], ip[1], ip[2], ip[3]);
device.setConfigurationUrl(configUrl);

device.enableSharedAvailability();
device.enableLastWill();

device.enableExtendedUniqueIds();

mqtt.setDiscoveryPrefix(ubi_parameter_10);
mqtt.setDataPrefix(ubi_parameter_11);

mqtt.begin(ubi_parameter_6, (uint16_t)ubi_parameter_7, ubi_parameter_8, ubi_parameter_9);

}
void loop() {
bool _reconnCurr = Reconnect;
if (_reconnCurr && !_reconnPrev) {
    mqtt.disconnect();
    mqtt.begin(ubi_parameter_6, (uint16_t)ubi_parameter_7, ubi_parameter_8, ubi_parameter_9);
}
_reconnPrev = _reconnCurr;
Connected = mqtt.isConnected();

mqtt.loop();

}