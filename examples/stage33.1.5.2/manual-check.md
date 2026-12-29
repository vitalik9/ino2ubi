# INO2UBI 2.25 — окончательная ручная проверка Professional во FLProg (33.1.5.2)

Комплект `Professional-13-final.zip` содержит ровно 13 самостоятельных UBI в каталоге `Professional/`. LCD и NTC взяты с этапа 33.1.5.1; остальные 11 обновлены на 33.1.5.2 для восстановления порядка и дерева настроек параметров. Два дополнительных общих контейнера `ESP-NOW-shared.ubi` и `FLProgHA-shared.ubi` находятся рядом с архивом в каталоге этапа. Файлы оригиналов остаются в examples. SHA-256 и соответствие исходных файлов указаны в manual-manifest.json.

**LCD исправлен.** Включён побайтово тот же LCD.ubi, который в 33.1.5.1 успешно скомпонован с реальными библиотеками LCD на ESP32 и ESP8266. Размеры BIN совпали с оригиналом. NTC и ESP-NOW RecNOW также имеют подтверждённые сборки; C++-токены RecNOW при восстановлении дерева параметров сохранены.

## Матрица

ESP32 — Arduino Core 2.0.17, ESP8266 — Core 3.1.2. Для образцов с условными ветвями проверять обе платформы. В колонке «Новый UBI» указано имя внутри Professional/.

| Блок | Платформа | Оригинал в examples | Новый UBI | Параметры, видимость и проверяемый алгоритм |
| --- | --- | --- | --- | --- |
| LCD Custom Char InToJon | ESP32 / ESP8266 | LCD_Custom_Char_InToJon_v1.2.ubi | LCD.ubi | Существующий LCD HD44780/RT_HW, LCD_ID=1, Char_ID=0 и 7, Char_Bits — 8 строк по 5 бит. Use_Reload=false/true, отсутствие/появление Reload. Сравнить Char и повторную загрузку символа. Исправленная нативная форма успешно скомпонована на обеих платформах. |
| SendNOW | ESP32 / ESP8266 | ESP-NOW_v1.3_(Code_-_Professional).ubi | ESP-NOW-SendNOW.ubi | MAC, ID=1, EDGE/CHANGE/BOTH, SND только по условию, восемь типов bool/byte/char/int/long/ulong/float/string, видимость одного IN, DN/OK, повторы. Проверить общий канал Wi-Fi, AP и LMK для допустимой адресной передачи. |
| RecNOW | ESP32 / ESP8266 | ESP-NOW_v1.3_(Code_-_Professional).ubi | ESP-NOW-RecNOW.ubi | ID=1, фильтр MAC и дубликатов false/true, восемь типов — ровно один выход OUT; NEW. Online/таймаут, MAC/RSSI/ID и MY_MAC по соответствующим условиям. В паре использовать общий ESP-NOW-shared.ubi. |
| in_8266 | ESP8266 | FastPinMode_8266_v2.1_(Code_-_Professional).ubi | FastPinMode-in_8266.ubi | Назначить физический цифровой вход, например D2 с доступным GPIO4. Подтяжка 0/1, антидребезг 10 мс и другое допустимое значение. Проверить x как выражение чтения, hasVariable=false, без отдельного сохранённого выходного значения. |
| Out_8266 | ESP8266 | FastPinMode_8266_v2.1_(Code_-_Professional).ubi | FastPinMode-Out_8266.ubi | Назначить физический цифровой выход, допустимые режимы 0/1/2. Сравнить x=false/true, работу на двух разных назначенных выводах. |
| Group_Out_8266 | ESP8266 | FastPinMode_8266_v2.1_(Code_-_Professional).ubi | FastPinMode-Group_Out_8266.ubi | 1, 2 и 10 пинов, выборочные комбинации Добавить пин_2..10. Видимость соответствующего выбора пина, условия _2.._10. Режимы 0/1/2, изменение x, порядок и целостность инициализатора массива. Использовать доступные разные GPIO. |
| NTC_intojon | ESP32 / ESP8266 | NTC_intojon_(Code_-_Professional).ubi | NTC.ubi | B=4300, Ra=9.53, R25=10, ADC_res=1023/1024/4095, NTC_connection=false/true. Diagnostics=false/true — выход Code отсутствует/присутствует; проверить крайние входы ниже 1% и выше 99%, Err/Code и температуру в рабочем диапазоне. |
| DeviceHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-DeviceHA.ubi | Один экземпляр. Общие MQTT параметры, порт 1883/1884, URL пустой/ручной/none, расширенный Unique ID false/true, Keep-Alive 15/другое. Reconnect по фронту, Connected, единая инициализация MQTT. |
| SwitchHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-SwitchHA.ubi | ID/имя/иконка, пустой/непустой класс и категория, оптимистичный режим и Retain false/true. InitState, Toggle, Avail, Led; команда HA через onSwitchCommand(bool, HASwitch*). |
| BinarySensorHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-BinarySensorHA.ubi | Класс/категория пустые и заданные, таймаут устаревания 0/ненулевой, задержка выключения 0/ненулевая. State/Avail/DelayedState, смена состояния и истечение таймаута. |
| ButtonHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-ButtonHA.ubi | ID/имя/иконка, классы restart/identify/update и пустой, категория, Retain false/true. Avail и импульс Pressed после onButtonCommand(HAButton*). |
| SensorNumHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-SensorNumHA.ubi | Точность PrecisionP0..P3, единица/класс/State Class/категория пустые и заданные, интервал 1000 мс и иной, гистерезис 0/ненулевой, Force Update false/true. Value/Send/Avail, сравнить публикацию при изменении и по принуждению. |
| SensorTextHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-SensorTextHA.ubi | ID/имя/иконка, категория пустая и заданная, таймаут 0/ненулевой, Force Update false/true. Value/Send/Avail, пустой и изменившийся текст, принудительная публикация. |

## Порядок ручной проверки

1. На одинаковом профиле платы открыть оригинальный и новый UBI, сверить типы, метки контактов, настройки параметров, видимость и назначение ресурсов. Записать результат отдельно для каждого условия таблицы.
2. Проверить компиляцию с реальными библиотеками и контекстом FLProg. LCD, NTC и ESP-NOW RecNOW прошли целевые полноценные сборки. Для FastPinMode требуется ESP8266_FAST_BT1.h, для FLProgHA — ArduinoHA.h. В проверочном окружении 33.1.5 эти два заголовка не найдены; для SendNOW необходимы выделенные FLProg временные переменные.
3. Для 12 многократно используемых блоков проверить два экземпляра с разными параметрами и назначенными ресурсами. DeviceHA должен ограничиваться одним. В пределах одного исходного контейнера общая инициализация, MQTT или ESP-NOW выполняются с общей областью; индивидуальные состояния и callback не должны смешиваться.
4. Для совместной проверки SendNOW/RecNOW использовать отдельный ESP-NOW-shared.ubi. Для всех шести HA-блоков — отдельный FLProgHA-shared.ubi. Эти два файла содержат единый набор общих настроек и общий код; в каждом блоке восстановлены ссылки на те же общие параметры.
5. В FastPinMode проверить порядок физических пинов и настроек, в Group_Out_8266 последовательность «Добавить пин_N» / «Выбрать пин_N». В ESP-NOW/FLProgHA проверить исходные папки общих и индивидуальных параметров, доступность и сохранение общих настроек при открытии разных блоков. На уровне нативного XML подтверждены порядок и ссылки для всех 13 блоков. Для LCD/NTC остаётся безопасное различие размещения чистых вспомогательных функций из Functions common в Declare instance. У всех 13 новых UBI действует read-only шаблон Professional; флаги количества экземпляров совпадают с оригиналом.

Аппаратные действия и связь с реальной сетью выполняет пользователь при наличии соответствующего оборудования. Автоматические этапы проверки не выполняли прошивку контроллеров и фактическую ручную работу во FLProg.
