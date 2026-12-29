// Реконструкция INO по выбранным нативным условиям FLProg
byte ubi_parameter_1 = 0; // par: Канал Wi-Fi | description: Канал Wi-Fi (0 = автоподстройка под канал роутера, 1..13 = фиксированный канал).
bool ubi_parameter_2 = true; // par: Управление Wi-Fi | description: Авто сохраняет штатное подключение Wi-Fi/AP в FLProg.
bool ubi_parameter_3 = true; // par: Режим приёма ESP32 (AP) | description: Поднимает скрытый AP-интерфейс на канале роутера для стабильного приёма unicast ESP-NOW от ESP8266.
bool ubi_parameter_4 = true; // par: AP только при сети | description: Отключает скрытую точку доступа при потере роутера.
bool ubi_parameter_5 = false; // par: Шифрование LMK | description: Включает аппаратное шифрование ESP-NOW (только для адресных MAC, не работает с FF:FF:FF:FF:FF:FF).
bool Send; // in: SND
float Data_float; // in: IN
bool Done; // out: DN
bool Success; // out: OK
String ubi_parameter_12 = "FF:FF:FF:FF:FF:FF"; // par: MAC получателя | description: MAC приёмника (XX:XX:XX:XX:XX:XX) или FF:FF:FF:FF:FF:FF.
byte ubi_parameter_13 = 1; // par: ID пакета (Send) | description: Идентификатор потока данных (0..255).
String ubi_parameter_14 = "EDGE"; // par: Триггер отправки | description: Условие запуска передачи пакета.
String ubi_parameter_15 = "float"; // par: Тип данных (Send) | description: Тип передаваемых данных.
byte ubi_parameter_16 = 3; // par: Повторы при ошибке | description: Повторы при отсутствии ACK (0..10).
#ifdef ESP32
  #include <WiFi.h>
  #include <esp_now.h>
  #include <esp_wifi.h>
#elif defined(ESP8266)
  #include <ESP8266WiFi.h>
  #include <espnow.h>
#else
  #error "Ошибка: блок ESP-NOW поддерживает только ESP8266 и ESP32!"
#endif

typedef struct __attribute__((packed)) {
  uint8_t packetId;
  uint8_t seqNum;
  uint8_t dataType;
  uint8_t payloadLen;
  uint8_t payload[240];
} espnow_msg_t;

#define ESPNOW_RX_QSIZE 8
#define ESPNOW_TX_QSIZE 8

typedef struct {
  volatile bool used;
  uint32_t rxMs;
  uint8_t srcMac[6];
  int16_t rssi;
  espnow_msg_t msg;
} espnow_rxSlot_t;

typedef struct {
  bool used;
  bool inFlight;
  uint8_t mac[6];
  uint8_t len;
  uint8_t retriesLeft;
  uint32_t lastMs;
  uint8_t *doneFlag;
  uint8_t *okFlag;
  espnow_msg_t msg;
} espnow_txSlot_t;

espnow_rxSlot_t espnow_rxQ[ESPNOW_RX_QSIZE];
espnow_txSlot_t espnow_txQ[ESPNOW_TX_QSIZE];
volatile uint8_t espnow_rxWr = 0;
volatile bool espnow_txEvtDone = false;
volatile bool espnow_txEvtOk = false;

#ifdef ESP32
portMUX_TYPE espnow_mux = portMUX_INITIALIZER_UNLOCKED;
#define ESPNOW_LOCK() portENTER_CRITICAL(&espnow_mux)
#define ESPNOW_UNLOCK() portEXIT_CRITICAL(&espnow_mux)
#else
#define ESPNOW_LOCK() noInterrupts()
#define ESPNOW_UNLOCK() interrupts()
#endif

bool espnow_parseMac(const String &macStr, uint8_t *macOut) {
  int v[6];
  if (sscanf(macStr.c_str(), "%x:%x:%x:%x:%x:%x", &v[0], &v[1], &v[2], &v[3], &v[4], &v[5]) == 6) {
    for (int i = 0; i < 6; ++i) macOut[i] = (uint8_t)v[i];
    return true;
  }
  return false;
}

bool espnow_isBroadcast(const uint8_t *mac) {
  for (int i = 0; i < 6; ++i) if (mac[i] != 0xFF) return false;
  return true;
}

String espnow_macToString(const uint8_t *mac) {
  char buf[18];
  snprintf(buf, sizeof(buf), "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  return String(buf);
}

void espnow_pushRx(const uint8_t *srcMac, int16_t rssi, const uint8_t *data, int len) {
  if (len < 4 || len > (int)sizeof(espnow_msg_t)) return;
  ESPNOW_LOCK();
  uint8_t idx = espnow_rxWr;
  for (uint8_t k = 0; k < ESPNOW_RX_QSIZE; ++k) {
    uint8_t cand = (idx + k) % ESPNOW_RX_QSIZE;
    if (!espnow_rxQ[cand].used) { idx = cand; break; }
  }
  espnow_rxWr = (idx + 1) % ESPNOW_RX_QSIZE;
  memcpy(&espnow_rxQ[idx].msg, data, len);
  if (srcMac != NULL) memcpy(espnow_rxQ[idx].srcMac, srcMac, 6);
  else memset(espnow_rxQ[idx].srcMac, 0, 6);
  espnow_rxQ[idx].rssi = rssi;
  espnow_rxQ[idx].rxMs = millis();
  espnow_rxQ[idx].used = true;
  ESPNOW_UNLOCK();
}

#ifdef ESP32
#if ESP_IDF_VERSION_MAJOR >= 5
void espnow_onRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  espnow_pushRx(info ? info->src_addr : NULL, (info && info->rx_ctrl) ? info->rx_ctrl->rssi : 0, data, len);
}
#else
void espnow_onRecv(const uint8_t *mac, const uint8_t *data, int len) {
  espnow_pushRx(mac, 0, data, len);
}
#endif
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 5, 0)
void espnow_onSent(const wifi_tx_info_t *info, esp_now_send_status_t status) {
  (void)info;
  espnow_txEvtOk = (status == ESP_NOW_SEND_SUCCESS);
  espnow_txEvtDone = true;
}
#else
void espnow_onSent(const uint8_t *mac, esp_now_send_status_t status) {
  (void)mac;
  espnow_txEvtOk = (status == ESP_NOW_SEND_SUCCESS);
  espnow_txEvtDone = true;
}
#endif
#elif defined(ESP8266)
void espnow_onRecv(uint8_t *mac, uint8_t *data, uint8_t len) {
  espnow_pushRx(mac, 0, data, len);
}
void espnow_onSent(uint8_t *mac, uint8_t status) {
  (void)mac;
  espnow_txEvtOk = (status == 0);
  espnow_txEvtDone = true;
}
#endif

bool espnow_inited = false;
bool espnow_apStartedByUs = false;

void espnow_enqueueTx(const uint8_t *mac, const espnow_msg_t *msg, uint8_t len, uint8_t retries, uint8_t *donePtr, uint8_t *okPtr) {
  int8_t slot = -1;
  for (uint8_t i = 0; i < ESPNOW_TX_QSIZE; ++i) {
    if (espnow_txQ[i].used && !espnow_txQ[i].inFlight && espnow_txQ[i].doneFlag == donePtr) { slot = i; break; }
  }
  if (slot < 0) {
    for (uint8_t i = 0; i < ESPNOW_TX_QSIZE; ++i) {
      if (!espnow_txQ[i].used) { slot = i; break; }
    }
  }
  if (slot < 0) { if (donePtr) *donePtr = 1; if (okPtr) *okPtr = 0; return; }
  espnow_txQ[slot].used = true;
  espnow_txQ[slot].inFlight = false;
  memcpy(espnow_txQ[slot].mac, mac, 6);
  memcpy(&espnow_txQ[slot].msg, msg, len);
  espnow_txQ[slot].len = len;
  espnow_txQ[slot].retriesLeft = retries;
  espnow_txQ[slot].doneFlag = donePtr;
  espnow_txQ[slot].okFlag = okPtr;
}

void espnow_processTx() {
  int8_t active = -1;
  for (uint8_t i = 0; i < ESPNOW_TX_QSIZE; ++i) {
    if (espnow_txQ[i].used && espnow_txQ[i].inFlight) { active = i; break; }
  }
  if (active >= 0) {
    espnow_txSlot_t &s = espnow_txQ[active];
    if (espnow_txEvtDone) {
      espnow_txEvtDone = false;
      if (espnow_txEvtOk) {
        if (s.okFlag) *s.okFlag = 1; if (s.doneFlag) *s.doneFlag = 1;
        s.used = false; s.inFlight = false;
      } else if (s.retriesLeft > 0) {
        s.retriesLeft--; s.lastMs = millis();
        esp_now_send(s.mac, (uint8_t *)&s.msg, s.len);
      } else {
        if (s.okFlag) *s.okFlag = 0; if (s.doneFlag) *s.doneFlag = 1;
        s.used = false; s.inFlight = false;
      }
    } else if (millis() - s.lastMs > 60) {
      if (s.retriesLeft > 0) {
        s.retriesLeft--; s.lastMs = millis(); espnow_txEvtDone = false;
        esp_now_send(s.mac, (uint8_t *)&s.msg, s.len);
      } else {
        if (s.okFlag) *s.okFlag = 0; if (s.doneFlag) *s.doneFlag = 1;
        s.used = false; s.inFlight = false;
      }
    }
    return;
  }
  for (uint8_t i = 0; i < ESPNOW_TX_QSIZE; ++i) {
    if (espnow_txQ[i].used && !espnow_txQ[i].inFlight) {
      espnow_txSlot_t &s = espnow_txQ[i];
      espnow_txEvtDone = false; s.inFlight = true; s.lastMs = millis();
      if (esp_now_send(s.mac, (uint8_t *)&s.msg, s.len) != 0) {
        if (s.okFlag) *s.okFlag = 0; if (s.doneFlag) *s.doneFlag = 1;
        s.used = false; s.inFlight = false;
      }
      break;
    }
  }
}

void espnow_applyRadioCfg() {
#ifdef ESP32
  WiFi.setSleep(false);
  esp_wifi_set_ps(WIFI_PS_NONE);
  if (WiFi.getMode() == WIFI_AP || WiFi.getMode() == WIFI_AP_STA) esp_wifi_set_bandwidth(WIFI_IF_AP, WIFI_BW_HT20);
#elif defined(ESP8266)
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
#endif
}

bool espnow_addPeerCfg(const uint8_t *mac, uint8_t chan) {
#ifdef ESP32
  esp_now_peer_info_t pi;
  memset(&pi, 0, sizeof(pi));
  memcpy(pi.peer_addr, mac, 6);
  pi.channel = chan;
  pi.ifidx = (WiFi.getMode() == WIFI_AP) ? WIFI_IF_AP : WIFI_IF_STA;
  pi.encrypt = false;
  return (esp_now_add_peer(&pi) == ESP_OK);
#elif defined(ESP8266)
  return (esp_now_add_peer((uint8_t *)mac, ESP_NOW_ROLE_COMBO, chan, NULL, 0) == 0);
#endif
}

String espnow_getOwnMac() {
#ifdef ESP32
  if (WiFi.getMode() == WIFI_AP || WiFi.getMode() == WIFI_AP_STA) return WiFi.softAPmacAddress();
#endif
  return WiFi.macAddress();
}

void espnow_ensureApBridge() {
#ifdef ESP32
  bool onlyWithRouter = ubi_parameter_4;
  bool wifiConnected = (WiFi.status() == WL_CONNECTED);
  if (onlyWithRouter && !wifiConnected) {
    if (espnow_apStartedByUs) {
      WiFi.softAPdisconnect(true);
      espnow_apStartedByUs = false;
      if (WiFi.getMode() == WIFI_AP_STA) WiFi.mode(WIFI_STA);
      byte ch = ubi_parameter_1;
      if (ch > 0 && ch <= 13) esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
    }
    return;
  }
  WiFiMode_t m = WiFi.getMode();
  uint8_t targetCh = wifiConnected ? (uint8_t)WiFi.channel() : (uint8_t)ubi_parameter_1;
  if (targetCh == 0) targetCh = 1;
  if (m == WIFI_STA || m == WIFI_OFF) {
    WiFi.mode(WIFI_AP_STA);
    char ssid[24];
    snprintf(ssid, sizeof(ssid), "ESPNOW_%04X", (uint16_t)(ESP.getEfuseMac() & 0xFFFF));
    WiFi.softAP(ssid, NULL, targetCh, 1, 0);
    espnow_apStartedByUs = true;
  } else if (m == WIFI_AP_STA && espnow_apStartedByUs) {
    static uint8_t lastApCh = 255;
    if (targetCh != lastApCh) {
      lastApCh = targetCh;
      char ssid[24];
      snprintf(ssid, sizeof(ssid), "ESPNOW_%04X", (uint16_t)(ESP.getEfuseMac() & 0xFFFF));
      WiFi.softAP(ssid, NULL, targetCh, 1, 0);
    }
  }
#endif
}

void espnow_setPmk() {}

void espnow_initStack() {
  if (espnow_inited) return;
  for (uint8_t i = 0; i < ESPNOW_RX_QSIZE; ++i) espnow_rxQ[i].used = false;
  for (uint8_t i = 0; i < ESPNOW_TX_QSIZE; ++i) { espnow_txQ[i].used = false; espnow_txQ[i].inFlight = false; }
  bool autoWifi = ubi_parameter_2;
  if (autoWifi) {
    WiFiMode_t curMode = WiFi.getMode();
    if (curMode == WIFI_OFF) { WiFi.mode(WIFI_STA); WiFi.disconnect(); }
    else if (curMode == WIFI_AP) { WiFi.mode(WIFI_AP_STA); }
  } else {
    WiFi.mode(WIFI_STA);
    WiFi.disconnect();
  }
  espnow_ensureApBridge();
  espnow_applyRadioCfg();
  byte ch = ubi_parameter_1;
  if (ch > 0 && ch <= 13 && WiFi.status() != WL_CONNECTED) {
#ifdef ESP32
    esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
#elif defined(ESP8266)
    wifi_set_channel(ch);
#endif
  }
  if (esp_now_init() == 0) {
    espnow_inited = true;
#ifdef ESP8266
    esp_now_set_self_role(ESP_NOW_ROLE_COMBO);
#endif
    espnow_setPmk();
    esp_now_register_recv_cb(espnow_onRecv);
    esp_now_register_send_cb(espnow_onSent);
    espnow_applyRadioCfg();
  }
}

void espnow_maintain() {
  if (!espnow_inited) espnow_initStack();
  espnow_processTx();
  uint32_t nowMs = millis();
  ESPNOW_LOCK();
  for (uint8_t i = 0; i < ESPNOW_RX_QSIZE; ++i) {
    if (espnow_rxQ[i].used && (nowMs - espnow_rxQ[i].rxMs > 100)) {
      espnow_rxQ[i].used = false;
    }
  }
  ESPNOW_UNLOCK();
  static uint32_t lastMaintain = 0;
  static wl_status_t lastWifiSt = WL_IDLE_STATUS;
  wl_status_t curWifiSt = WiFi.status();
  if (curWifiSt != lastWifiSt || nowMs - lastMaintain > 1000) {
    lastWifiSt = curWifiSt;
    lastMaintain = nowMs;
    espnow_ensureApBridge();
    espnow_applyRadioCfg();
  }
}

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
espnow_initStack();

espnow_initStack();
String targetMacStr = ubi_parameter_12;
peerValid = espnow_parseMac(targetMacStr, peerMac);
espnow_ensurePeer();

}
void loop() {
espnow_maintain();
if (instDone) {
  instDone = 0;
  Success = (instOk != 0);
  Done = true;
} else {
  Done = false;
}
memset(&txMsg, 0, sizeof(txMsg));
txMsg.packetId = ubi_parameter_13;

bool trig = false;

if (trig && peerValid) {
  espnow_ensurePeer();
  txSeq++;
  if (txSeq == 0) txSeq = 1;
  txMsg.seqNum = txSeq;
  espnow_enqueueTx(peerMac, &txMsg, 4 + txMsg.payloadLen, ubi_parameter_16, &instDone, &instOk);
  espnow_processTx();
}

}