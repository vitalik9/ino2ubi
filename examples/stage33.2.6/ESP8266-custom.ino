// Реконструкция INO по выбранным нативным условиям FLProg

#include <Ticker.h>
#include <AsyncMqttClient.h>
bool ubi_output_1; // out: 
bool ubi_parameter_2 = true; // par: esp выбор
int ubi_parameter_4 = 1883; // par: mqttPort
bool ubi_parameter_8 = false; // par: настройки по умолчанию
byte reconnectTime = 3; // par: reconnectTime | description: Через сколько секунд делать попытку подключиться к брокеру, если он недоступен
int keepAlive = 15; // par: keepAlive | description: Через сколько секунд брокер разорвет соединение с esp, если esp станет недоступна
bool cleanSession = false; // par: cleanSession
bool willRetain = false; // par: willRetain | description: Last Will Retain
byte willQos = 1; // par: willQos | description: Last Will QoS


String mqttServer;
int mqttPort;
String mqttUser;
String mqttPassword;
String mqttClientId;
bool mqttConnected;
std::vector<String> inputTopic;
std::vector<String> inputMessage;
AsyncMqttClient mqttClient;
Ticker mqttReconnectTimer;
WiFiEventHandler wifiConnectHandler;
WiFiEventHandler wifiDisconnectHandler;
uint16_t pubPacketId;


void onMqttMessage(char* topic, char* payload, AsyncMqttClientMessageProperties properties, size_t len, size_t index, size_t total)
{
    char msg[len + 1];
    for (size_t i = 0; i < len; i++) 
    {
        	msg[i] = payload[i];
    }
    msg[len] = '\0';
    inputTopic.push_back(String(topic));
    inputMessage.push_back(String(msg));
}
void onWifiConnect(const WiFiEventStationModeGotIP& event)
{
    connectToMqtt();
}
void onWifiDisconnect(const WiFiEventStationModeDisconnected& event)
{
    mqttReconnectTimer.detach();
}

void connectToMqtt()
{
    if ("default" == "default") 
    {
        	mqttClient.setWill(mqttClientId.c_str(), willQos, willRetain, "0");
    }
     else 
    {
        	mqttClient.setWill("default", willQos, willRetain, "0");
    }
    mqttClient.setClientId(mqttClientId.c_str());
    mqttClient.setServer(mqttServer.c_str(), mqttPort);
    mqttClient.setCredentials(mqttUser.c_str(), mqttPassword.c_str());
    mqttClient.connect();
}
void onMqttDisconnect(AsyncMqttClientDisconnectReason reason)
{
    mqttConnected = false;
    ubi_output_1 = mqttConnected;
    	
    if (WiFi.isConnected()) 
    {
            mqttReconnectTimer.once(reconnectTime, connectToMqtt);
    }
}
void onMqttConnect(bool sessionPresent)
{
    mqttConnected = true;
    ubi_output_1 = mqttConnected;
    if ("default" == "default") 
    {
        	mqttClient.publish(mqttClientId.c_str(), willQos, willRetain, "1");
    }
     else 
    {
        	mqttClient.publish("default", willQos, willRetain, "1");
    }
}


void onMqttPublish(uint16_t packetId)
{
    pubPacketId = packetId;
}
void sub(const String &topic, String &message, const byte &qos, bool &received, bool &subscribed, const bool &unsubscribe, bool &rTrig)
{
    received = false;
    if (unsubscribe) 
    {
        	if (!rTrig) 
        {
            		uint16_t packetId = mqttClient.unsubscribe(topic.c_str());
            		if (packetId > 0) 
            {
                			rTrig = true;
                			subscribed = false;
                			for (uint8_t i = 0; i < inputTopic.size(); i++) 
                {
                    				if (inputTopic[i] == topic) 
                    {
                        					inputTopic.erase(inputTopic.begin() + i);
                        					inputMessage.erase(inputMessage.begin() + i);
                        					if (inputTopic.empty()) 
                        {
                            						inputTopic.shrink_to_fit();
                            						inputMessage.shrink_to_fit();
                            					
                        }
                        				
                    }
                    			
                }
                		
            }
            	
        }
    }
     else 
    {
        	rTrig = false;
        	for (uint8_t i = 0; i < inputTopic.size(); i++) 
        {
            		if (inputTopic[i] == topic) 
            {
                			received = true;
                			message = inputMessage[i];
                			inputTopic.erase(inputTopic.begin() + i);
                			inputMessage.erase(inputMessage.begin() + i);
                			if (inputTopic.empty()) 
                {
                    				inputTopic.shrink_to_fit();
                    				inputMessage.shrink_to_fit();
                    			
                }
                			break;
                		
            }
            	
        }
        	if (mqttClient.connected()) 
        {
            		if (!subscribed) 
            {
                			uint16_t packetId = mqttClient.subscribe(topic.c_str(), qos);
                			if (packetId > 0) 
                {
                    				subscribed = true;
                    			
                }
                		
            }
            	
        }
         else 
        {
            		subscribed = false;
            	
        }
    }
}
void pub(const bool &send, const String &topic, const String &message, const byte &qos, const bool &retain, bool &qosDelivered, uint16_t &packetId, bool &rTrig)
{
    if (send) 
    {
        	if (!rTrig) 
        {
            		packetId = mqttClient.publish(topic.c_str(), qos, retain, message.c_str());
            		if (packetId > 0) 
            {
                			rTrig = true;
                		
            }
            	
        }
    }
     else 
    {
        	rTrig = false;
        	qosDelivered = false;
    }
    if (packetId > 1 && packetId == pubPacketId) 
    {
        	qosDelivered = true;
        	packetId = 0;
    }
}
void setup() {

 wifiConnectHandler = WiFi.onStationModeGotIP(onWifiConnect);
    wifiDisconnectHandler = WiFi.onStationModeDisconnected(onWifiDisconnect);
    mqttClient.onMessage(onMqttMessage);
    mqttClient.onConnect(onMqttConnect);
    mqttClient.onDisconnect(onMqttDisconnect);
    mqttClient.onPublish(onMqttPublish);
  
    mqttClient.setKeepAlive(keepAlive);
    mqttClient.setCleanSession(cleanSession);
}
void loop() {
    
    mqttServer = (String ("mqttServer"));
    mqttPort = (ubi_parameter_4);
    mqttUser = (String ("mqttUser"));
    mqttPassword = (String ("mqttPassword"));
    mqttClientId = (String ("id"));



}// INO2UBI_CONTAINER_REQUIRED
// INO2UBI_CONTAINER_V1 {"shared":{"variables":{},"conditions":[],"codeParts":[],"physicalPins":[],"temporary":[],"issues":[]},"block":{"variables":{"ubi_output_1":{"role":"output","type":"bool","alias":"","conditionType":"none","default":null,"nativeName":"mqttConnected","nativeStoredOutputCode":[{"text":"mqttConnected = ","isTextConstant":false,"isComment":false}]},"ubi_parameter_2":{"role":"parameter","type":"bool","alias":"esp выбор","scope":"instance","folder":[],"description":"","descriptionFormat":"string","isInsertWithoutBrackets":false,"species":"select","choices":[{"value":true,"label":"esp8266"},{"value":false,"label":"esp32"}],"default":"true","conditionType":"none"},"ubi_parameter_3":{"role":"parameter","type":"String","alias":"mqttServer","scope":"instance","folder":[],"description":"","descriptionFormat":"string","isInsertWithoutBrackets":true,"species":"input","default":"\"mqttServer\"","conditionType":"none","nativeQuotedString":true},"ubi_parameter_4":{"role":"parameter","type":"int","alias":"mqttPort","scope":"instance","folder":[],"description":"","descriptionFormat":"string","isInsertWithoutBrackets":false,"species":"input","default":"1883","conditionType":"none"},"ubi_parameter_5":{"role":"parameter","type":"String","alias":"mqttUser","scope":"instance","folder":[],"description":"","descriptionFormat":"string","isInsertWithoutBrackets":true,"species":"input","default":"\"mqttUser\"","conditionType":"none","nativeQuotedString":true},"ubi_parameter_6":{"role":"parameter","type":"String","alias":"mqttPassword","scope":"instance","folder":[],"description":"","descriptionFormat":"string","isInsertWithoutBrackets":true,"species":"input","default":"\"mqttPassword\"","conditionType":"none","nativeQuotedString":true},"ubi_parameter_7":{"role":"parameter","type":"String","alias":"mqttClientId","scope":"instance","folder":[],"description":"","descriptionFormat":"string","isInsertWithoutBrackets":true,"species":"input","default":"\"id\"","conditionType":"none","nativeQuotedString":true},"ubi_parameter_8":{"role":"parameter","type":"bool","alias":"настройки по умолчанию","scope":"instance","folder":[],"description":"","descriptionFormat":"string","isInsertWithoutBrackets":false,"species":"checkbox","checkboxText":"использовать настройки по умолчанию","default":"true","conditionType":"none"},"reconnectTime":{"role":"parameter","type":"byte","alias":"reconnectTime","scope":"instance","folder":[],"description":"Через сколько секунд делать попытку подключиться к брокеру, если он недоступен","descriptionFormat":"text","isInsertWithoutBrackets":false,"species":"input","minimumValue":"2","maximumValue":"5","default":"3","conditionType":"true","condition":"настройки по умолчанию false"},"keepAlive":{"role":"parameter","type":"int","alias":"keepAlive","scope":"instance","folder":[],"description":"Через сколько секунд брокер разорвет соединение с esp, если esp станет недоступна","descriptionFormat":"text","isInsertWithoutBrackets":false,"species":"input","default":"15","conditionType":"true","condition":"настройки по умолчанию false"},"cleanSession":{"role":"parameter","type":"bool","alias":"cleanSession","scope":"instance","folder":[],"description":"","descriptionFormat":"string","isInsertWithoutBrackets":false,"species":"select","choices":[{"value":true,"label":"true"},{"value":false,"label":"false"}],"default":"false","conditionType":"true","condition":"настройки по умолчанию false"},"willTopic":{"role":"parameter","type":"String","alias":"willTopic","scope":"instance","folder":[],"description":"По умолчанию Will топик равен установленному значению на входе\n mqttClientId, можно указать любой другой топик вместо слова default","descriptionFormat":"text","isInsertWithoutBrackets":true,"species":"input","default":"\"default\"","conditionType":"true","condition":"настройки по умолчанию false","nativeQuotedString":true},"willMessageOnline":{"role":"parameter","type":"String","alias":"willMessageOnline","scope":"instance","folder":[],"description":"Last Will сообщение при подключении esp к брокеру","descriptionFormat":"text","isInsertWithoutBrackets":true,"species":"input","default":"\"1\"","conditionType":"true","condition":"настройки по умолчанию false","nativeQuotedString":true},"willMessageOffline":{"role":"parameter","type":"String","alias":"willMessageOffline","scope":"instance","folder":[],"description":"Last Will сообщение при отключении esp от брокера","descriptionFormat":"text","isInsertWithoutBrackets":true,"species":"input","default":"\"0\"","conditionType":"true","condition":"настройки по умолчанию false","nativeQuotedString":true},"willRetain":{"role":"parameter","type":"bool","alias":"willRetain","scope":"instance","folder":[],"description":"Last Will Retain","descriptionFormat":"text","isInsertWithoutBrackets":false,"species":"select","choices":[{"value":true,"label":"true"},{"value":false,"label":"false"}],"default":"false","conditionType":"true","condition":"настройки по умолчанию false"},"willQos":{"role":"parameter","type":"byte","alias":"willQos","scope":"instance","folder":[],"description":"Last Will QoS","descriptionFormat":"text","isInsertWithoutBrackets":false,"species":"input","minimumValue":"0","maximumValue":"2","default":"1","conditionType":"true","condition":"настройки по умолчанию false"}},"conditions":[{"name":"настройки по умолчанию false","scope":"instance","parts":[{"parameter":"ubi_parameter_8","operator":"==","value":false,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true,"nativeName":"настройки по умолчанию false"},{"name":"настройки по умолчанию true","scope":"instance","parts":[{"parameter":"ubi_parameter_8","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true,"nativeName":"настройки по умолчанию true"},{"name":"esp  8266","scope":"instance","parts":[{"parameter":"ubi_parameter_2","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true,"nativeName":"esp  8266"},{"name":"esp 32","scope":"instance","parts":[{"parameter":"ubi_parameter_2","operator":"==","value":false,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true,"nativeName":"esp 32"}],"codeParts":[{"name":"lib","nativeName":"lib","nativeKey":173,"scope":"instance","section":"declare","position":"start","nativePosition":"start","nativeHiddenInclude":false,"conditionType":"none","source":"\n#include <Ticker.h>\n#include <AsyncMqttClient.h>","nativeTokens":[{"text":"\n#include <Ticker.h>\n#include <AsyncMqttClient.h>"}]},{"name":"const","nativeName":"const","nativeKey":211,"scope":"instance","section":"declare","position":"stop","nativePosition":"stop","nativeHiddenInclude":false,"conditionType":"true","condition":"esp  8266","source":"\nString mqttServer;\nint mqttPort;\nString mqttUser;\nString mqttPassword;\nString mqttClientId;\nbool mqttConnected;\nstd::vector<String> inputTopic;\nstd::vector<String> inputMessage;\nAsyncMqttClient mqttClient;\nTicker mqttReconnectTimer;\nWiFiEventHandler wifiConnectHandler;\nWiFiEventHandler wifiDisconnectHandler;\nuint16_t pubPacketId;\n","nativeTokens":[{"text":"\nString mqttServer;\nint mqttPort;\nString mqttUser;\nString mqttPassword;\nString mqttClientId;\nbool mqttConnected;\nstd::vector<String> inputTopic;\nstd::vector<String> inputMessage;\nAsyncMqttClient mqttClient;\nTicker mqttReconnectTimer;\nWiFiEventHandler wifiConnectHandler;\nWiFiEventHandler wifiDisconnectHandler;\nuint16_t pubPacketId;\n"}]},{"name":"const1","nativeName":"const1","nativeKey":323,"scope":"instance","section":"declare","position":"stop","nativePosition":"stop","nativeHiddenInclude":false,"conditionType":"true","condition":"esp 32","source":"String mqttServer;\nint mqttPort;\nString mqttUser;\nString mqttPassword;\nString mqttClientId;\nbool mqttConnected;\nstd::vector<String> inputTopic;\nstd::vector<String> inputMessage;\nAsyncMqttClient mqttClient;\nTicker mqttReconnectTimer;\nuint16_t pubPacketId;","nativeTokens":[{"text":"String mqttServer;\nint mqttPort;\nString mqttUser;\nString mqttPassword;\nString mqttClientId;\nbool mqttConnected;\nstd::vector<String> inputTopic;\nstd::vector<String> inputMessage;\nAsyncMqttClient mqttClient;\nTicker mqttReconnectTimer;\nuint16_t pubPacketId;"}]},{"name":"setup","nativeName":"setup","nativeKey":425,"scope":"instance","section":"setup","position":"stop","nativePosition":"stop","nativeHiddenInclude":false,"conditionType":"true","condition":"esp  8266","source":"\n wifiConnectHandler = WiFi.onStationModeGotIP(onWifiConnect);\n    wifiDisconnectHandler = WiFi.onStationModeDisconnected(onWifiDisconnect);\n    mqttClient.onMessage(onMqttMessage);\n    mqttClient.onConnect(onMqttConnect);\n    mqttClient.onDisconnect(onMqttDisconnect);\n    mqttClient.onPublish(onMqttPublish);\n  ","nativeTokens":[{"text":"\n wifiConnectHandler = WiFi.onStationModeGotIP(onWifiConnect);\n    wifiDisconnectHandler = WiFi.onStationModeDisconnected(onWifiDisconnect);\n    mqttClient.onMessage(onMqttMessage);\n    mqttClient.onConnect(onMqttConnect);\n    mqttClient.onDisconnect(onMqttDisconnect);\n    mqttClient.onPublish(onMqttPublish);\n  "}]},{"name":"setup1","nativeName":"setup1","nativeKey":446,"scope":"instance","section":"setup","position":"stop","nativePosition":"stop","nativeHiddenInclude":false,"conditionType":"true","condition":"esp 32","source":"  WiFi.onEvent(WiFiEvent);\n    mqttClient.onMessage(onMqttMessage);\n    mqttClient.onConnect(onMqttConnect);\n    mqttClient.onDisconnect(onMqttDisconnect);\n    mqttClient.onPublish(onMqttPublish);","nativeTokens":[{"text":"  WiFi.onEvent(WiFiEvent);\n    mqttClient.onMessage(onMqttMessage);\n    mqttClient.onConnect(onMqttConnect);\n    mqttClient.onDisconnect(onMqttDisconnect);\n    mqttClient.onPublish(onMqttPublish);"}]},{"name":"set1","nativeName":"set1","nativeKey":467,"scope":"instance","section":"setup","position":"stop","nativePosition":"stop","nativeHiddenInclude":false,"conditionType":"true","condition":"настройки по умолчанию false","source":"    mqttClient.setKeepAlive(keepAlive);\n    mqttClient.setCleanSession(cleanSession);","nativeTokens":[{"text":"    mqttClient.setKeepAlive("},{"kind":"parameter","name":"keepAlive"},{"text":");\n    mqttClient.setCleanSession("},{"kind":"parameter","name":"cleanSession"},{"text":");"}]},{"name":"set2","nativeName":"set2","nativeKey":592,"scope":"instance","section":"setup","position":"stop","nativePosition":"stop","nativeHiddenInclude":false,"conditionType":"true","condition":"настройки по умолчанию true","source":"\n    mqttClient.setKeepAlive(15);\n    mqttClient.setCleanSession(0);","nativeTokens":[{"text":"\n    mqttClient.setKeepAlive(15);\n    mqttClient.setCleanSession(0);"}]},{"name":"broker","nativeName":"broker","nativeKey":641,"scope":"instance","section":"loop","position":"start","nativePosition":"start","nativeHiddenInclude":false,"conditionType":"none","source":"    \n    mqttServer = (String (\"mqttServer\"));\n    mqttPort = (ubi_parameter_4);\n    mqttUser = (String (\"mqttUser\"));\n    mqttPassword = (String (\"mqttPassword\"));\n    mqttClientId = (String (\"id\"));\n\n\n","nativeTokens":[{"text":"    \n    mqttServer = (String ("},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"ubi_parameter_3","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":"));\n    mqttPort = ("},{"kind":"parameter","name":"ubi_parameter_4"},{"text":");\n    mqttUser = (String ("},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"ubi_parameter_5","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":"));\n    mqttPassword = (String ("},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"ubi_parameter_6","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":"));\n    mqttClientId = (String ("},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"ubi_parameter_7","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":"));\n\n\n"}]},{"name":"all","nativeName":"all","nativeKey":912,"scope":"instance","section":"function","position":"neitral","nativePosition":"neitral","nativeHiddenInclude":false,"conditionType":"true","condition":"esp  8266","source":"\nvoid onMqttMessage(char* topic, char* payload, AsyncMqttClientMessageProperties properties, size_t len, size_t index, size_t total)\n{\n    char msg[len + 1];\n    for (size_t i = 0; i < len; i++) \n    {\n        \tmsg[i] = payload[i];\n    }\n    msg[len] = '\\0';\n    inputTopic.push_back(String(topic));\n    inputMessage.push_back(String(msg));\n}\nvoid onWifiConnect(const WiFiEventStationModeGotIP& event)\n{\n    connectToMqtt();\n}\nvoid onWifiDisconnect(const WiFiEventStationModeDisconnected& event)\n{\n    mqttReconnectTimer.detach();\n}\n","nativeTokens":[{"text":"\nvoid onMqttMessage(char* topic, char* payload, AsyncMqttClientMessageProperties properties, size_t len, size_t index, size_t total)\n{\n    char msg[len + 1];\n    for (size_t i = 0; i < len; i++) \n    {\n        \tmsg[i] = payload[i];\n    }\n    msg[len] = "},{"text":"'\\0'","isTextConstant":true},{"text":";\n    inputTopic.push_back(String(topic));\n    inputMessage.push_back(String(msg));\n}\nvoid onWifiConnect(const WiFiEventStationModeGotIP& event)\n{\n    connectToMqtt();\n}\nvoid onWifiDisconnect(const WiFiEventStationModeDisconnected& event)\n{\n    mqttReconnectTimer.detach();\n}\n"}]},{"name":"all1","nativeName":"all1","nativeKey":1017,"scope":"instance","section":"function","position":"neitral","nativePosition":"neitral","nativeHiddenInclude":false,"conditionType":"true","condition":"esp 32","source":"void onMqttMessage(char* topic, char* payload, AsyncMqttClientMessageProperties properties, size_t len, size_t index, size_t total)\n{\n    char msg[len + 1];\n    for (size_t i = 0; i < len; i++) \n    {\n        \tmsg[i] = payload[i];\n    }\n    msg[len] = '\\0';\n    inputTopic.push_back(String(topic));\n    inputMessage.push_back(String(msg));\n}\n","nativeTokens":[{"text":"void onMqttMessage(char* topic, char* payload, AsyncMqttClientMessageProperties properties, size_t len, size_t index, size_t total)\n{\n    char msg[len + 1];\n    for (size_t i = 0; i < len; i++) \n    {\n        \tmsg[i] = payload[i];\n    }\n    msg[len] = "},{"text":"'\\0'","isTextConstant":true},{"text":";\n    inputTopic.push_back(String(topic));\n    inputMessage.push_back(String(msg));\n}\n"}]},{"name":"a1","nativeName":"a1","nativeKey":1091,"scope":"instance","section":"function","position":"neitral","nativePosition":"neitral","nativeHiddenInclude":false,"conditionType":"true","condition":"настройки по умолчанию false","source":"void connectToMqtt()\n{\n    if (\"default\" == \"default\") \n    {\n        \tmqttClient.setWill(mqttClientId.c_str(), willQos, willRetain, \"0\");\n    }\n     else \n    {\n        \tmqttClient.setWill(\"default\", willQos, willRetain, \"0\");\n    }\n    mqttClient.setClientId(mqttClientId.c_str());\n    mqttClient.setServer(mqttServer.c_str(), mqttPort);\n    mqttClient.setCredentials(mqttUser.c_str(), mqttPassword.c_str());\n    mqttClient.connect();\n}\nvoid onMqttDisconnect(AsyncMqttClientDisconnectReason reason)\n{\n    mqttConnected = false;\n    ubi_output_1 = mqttConnected;\n    \t\n    if (WiFi.isConnected()) \n    {\n            mqttReconnectTimer.once(reconnectTime, connectToMqtt);\n    }\n}\nvoid onMqttConnect(bool sessionPresent)\n{\n    mqttConnected = true;\n    ubi_output_1 = mqttConnected;\n    if (\"default\" == \"default\") \n    {\n        \tmqttClient.publish(mqttClientId.c_str(), willQos, willRetain, \"1\");\n    }\n     else \n    {\n        \tmqttClient.publish(\"default\", willQos, willRetain, \"1\");\n    }\n}","nativeTokens":[{"text":"void connectToMqtt()\n{\n    if ("},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"willTopic","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":" == "},{"text":"\"default\"","isTextConstant":true},{"text":") \n    {\n        \tmqttClient.setWill(mqttClientId.c_str(), "},{"kind":"parameter","name":"willQos"},{"text":", "},{"kind":"parameter","name":"willRetain"},{"text":", "},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"willMessageOffline","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":");\n    }\n     else \n    {\n        \tmqttClient.setWill("},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"willTopic","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":", "},{"kind":"parameter","name":"willQos"},{"text":", "},{"kind":"parameter","name":"willRetain"},{"text":", "},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"willMessageOffline","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":");\n    }\n    mqttClient.setClientId(mqttClientId.c_str());\n    mqttClient.setServer(mqttServer.c_str(), mqttPort);\n    mqttClient.setCredentials(mqttUser.c_str(), mqttPassword.c_str());\n    mqttClient.connect();\n}\nvoid onMqttDisconnect(AsyncMqttClientDisconnectReason reason)\n{\n    mqttConnected = false;\n    "},{"kind":"contact","name":"ubi_output_1"},{"text":" = mqttConnected;\n    \t\n    if (WiFi.isConnected()) \n    {\n            mqttReconnectTimer.once("},{"kind":"parameter","name":"reconnectTime"},{"text":", connectToMqtt);\n    }\n}\nvoid onMqttConnect(bool sessionPresent)\n{\n    mqttConnected = true;\n    "},{"kind":"contact","name":"ubi_output_1"},{"text":" = mqttConnected;\n    if ("},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"willTopic","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":" == "},{"text":"\"default\"","isTextConstant":true},{"text":") \n    {\n        \tmqttClient.publish(mqttClientId.c_str(), "},{"kind":"parameter","name":"willQos"},{"text":", "},{"kind":"parameter","name":"willRetain"},{"text":", "},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"willMessageOnline","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":");\n    }\n     else \n    {\n        \tmqttClient.publish("},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"willTopic","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":", "},{"kind":"parameter","name":"willQos"},{"text":", "},{"kind":"parameter","name":"willRetain"},{"text":", "},{"text":"\"","isTextConstant":true},{"kind":"parameter","name":"willMessageOnline","isTextConstant":true},{"text":"\"","isTextConstant":true},{"text":");\n    }\n}"}]},{"name":"a11","nativeName":"a11","nativeKey":1811,"scope":"instance","section":"function","position":"neitral","nativePosition":"neitral","nativeHiddenInclude":false,"conditionType":"true","condition":"настройки по умолчанию true","source":"\nvoid connectToMqtt()\n{\n    if (\"default\" == \"default\") \n    {\n        \tmqttClient.setWill(mqttClientId.c_str(), 1, 0, \"0\");\n    }\n     else \n    {\n        \tmqttClient.setWill(\"default\", 1, 0, \"0\");\n    }\n    mqttClient.setClientId(mqttClientId.c_str());\n    mqttClient.setServer(mqttServer.c_str(), mqttPort);\n    mqttClient.setCredentials(mqttUser.c_str(), mqttPassword.c_str());\n    mqttClient.connect();\n}\nvoid onMqttDisconnect(AsyncMqttClientDisconnectReason reason)\n{\n    mqttConnected = false;\n       ubi_output_1 = mqttConnected;\n    \t\n    if (WiFi.isConnected()) \n    {\n            mqttReconnectTimer.once(5, connectToMqtt);\n    }\n}\nvoid onMqttConnect(bool sessionPresent)\n{\n    mqttConnected = true;\n   ubi_output_1 = mqttConnected;\n    if (\"default\" == \"default\") \n    {\n        \tmqttClient.publish(mqttClientId.c_str(), 1, 0, \"1\");\n    }\n     else \n    {\n        \tmqttClient.publish(\"default\", 1, 0, \"1\");\n    }\n}","nativeTokens":[{"text":"\nvoid connectToMqtt()\n{\n    if ("},{"text":"\"default\"","isTextConstant":true},{"text":" == "},{"text":"\"default\"","isTextConstant":true},{"text":") \n    {\n        \tmqttClient.setWill(mqttClientId.c_str(), 1, 0, "},{"text":"\"0\"","isTextConstant":true},{"text":");\n    }\n     else \n    {\n        \tmqttClient.setWill("},{"text":"\"default\"","isTextConstant":true},{"text":", 1, 0, "},{"text":"\"0\"","isTextConstant":true},{"text":");\n    }\n    mqttClient.setClientId(mqttClientId.c_str());\n    mqttClient.setServer(mqttServer.c_str(), mqttPort);\n    mqttClient.setCredentials(mqttUser.c_str(), mqttPassword.c_str());\n    mqttClient.connect();\n}\nvoid onMqttDisconnect(AsyncMqttClientDisconnectReason reason)\n{\n    mqttConnected = false;\n       "},{"kind":"contact","name":"ubi_output_1"},{"text":" = mqttConnected;\n    \t\n    if (WiFi.isConnected()) \n    {\n            mqttReconnectTimer.once(5, connectToMqtt);\n    }\n}\nvoid onMqttConnect(bool sessionPresent)\n{\n    mqttConnected = true;\n   "},{"kind":"contact","name":"ubi_output_1"},{"text":" = mqttConnected;\n    if ("},{"text":"\"default\"","isTextConstant":true},{"text":" == "},{"text":"\"default\"","isTextConstant":true},{"text":") \n    {\n        \tmqttClient.publish(mqttClientId.c_str(), 1, 0, "},{"text":"\"1\"","isTextConstant":true},{"text":");\n    }\n     else \n    {\n        \tmqttClient.publish("},{"text":"\"default\"","isTextConstant":true},{"text":", 1, 0, "},{"text":"\"1\"","isTextConstant":true},{"text":");\n    }\n}"}]},{"name":"a2","nativeName":"a2","nativeKey":2102,"scope":"instance","section":"function","position":"neitral","nativePosition":"neitral","nativeHiddenInclude":false,"conditionType":"true","condition":"esp  8266","source":"\n\nvoid onMqttPublish(uint16_t packetId)\n{\n    pubPacketId = packetId;\n}\nvoid sub(const String &topic, String &message, const byte &qos, bool &received, bool &subscribed, const bool &unsubscribe, bool &rTrig)\n{\n    received = false;\n    if (unsubscribe) \n    {\n        \tif (!rTrig) \n        {\n            \t\tuint16_t packetId = mqttClient.unsubscribe(topic.c_str());\n            \t\tif (packetId > 0) \n            {\n                \t\t\trTrig = true;\n                \t\t\tsubscribed = false;\n                \t\t\tfor (uint8_t i = 0; i < inputTopic.size(); i++) \n                {\n                    \t\t\t\tif (inputTopic[i] == topic) \n                    {\n                        \t\t\t\t\tinputTopic.erase(inputTopic.begin() + i);\n                        \t\t\t\t\tinputMessage.erase(inputMessage.begin() + i);\n                        \t\t\t\t\tif (inputTopic.empty()) \n                        {\n                            \t\t\t\t\t\tinputTopic.shrink_to_fit();\n                            \t\t\t\t\t\tinputMessage.shrink_to_fit();\n                            \t\t\t\t\t\n                        }\n                        \t\t\t\t\n                    }\n                    \t\t\t\n                }\n                \t\t\n            }\n            \t\n        }\n    }\n     else \n    {\n        \trTrig = false;\n        \tfor (uint8_t i = 0; i < inputTopic.size(); i++) \n        {\n            \t\tif (inputTopic[i] == topic) \n            {\n                \t\t\treceived = true;\n                \t\t\tmessage = inputMessage[i];\n                \t\t\tinputTopic.erase(inputTopic.begin() + i);\n                \t\t\tinputMessage.erase(inputMessage.begin() + i);\n                \t\t\tif (inputTopic.empty()) \n                {\n                    \t\t\t\tinputTopic.shrink_to_fit();\n                    \t\t\t\tinputMessage.shrink_to_fit();\n                    \t\t\t\n                }\n                \t\t\tbreak;\n                \t\t\n            }\n            \t\n        }\n        \tif (mqttClient.connected()) \n        {\n            \t\tif (!subscribed) \n            {\n                \t\t\tuint16_t packetId = mqttClient.subscribe(topic.c_str(), qos);\n                \t\t\tif (packetId > 0) \n                {\n                    \t\t\t\tsubscribed = true;\n                    \t\t\t\n                }\n                \t\t\n            }\n            \t\n        }\n         else \n        {\n            \t\tsubscribed = false;\n            \t\n        }\n    }\n}\nvoid pub(const bool &send, const String &topic, const String &message, const byte &qos, const bool &retain, bool &qosDelivered, uint16_t &packetId, bool &rTrig)\n{\n    if (send) \n    {\n        \tif (!rTrig) \n        {\n            \t\tpacketId = mqttClient.publish(topic.c_str(), qos, retain, message.c_str());\n            \t\tif (packetId > 0) \n            {\n                \t\t\trTrig = true;\n                \t\t\n            }\n            \t\n        }\n    }\n     else \n    {\n        \trTrig = false;\n        \tqosDelivered = false;\n    }\n    if (packetId > 1 && packetId == pubPacketId) \n    {\n        \tqosDelivered = true;\n        \tpacketId = 0;\n    }\n}","nativeTokens":[{"text":"\n\nvoid onMqttPublish(uint16_t packetId)\n{\n    pubPacketId = packetId;\n}\nvoid sub(const String &topic, String &message, const byte &qos, bool &received, bool &subscribed, const bool &unsubscribe, bool &rTrig)\n{\n    received = false;\n    if (unsubscribe) \n    {\n        \tif (!rTrig) \n        {\n            \t\tuint16_t packetId = mqttClient.unsubscribe(topic.c_str());\n            \t\tif (packetId > 0) \n            {\n                \t\t\trTrig = true;\n                \t\t\tsubscribed = false;\n                \t\t\tfor (uint8_t i = 0; i < inputTopic.size(); i++) \n                {\n                    \t\t\t\tif (inputTopic[i] == topic) \n                    {\n                        \t\t\t\t\tinputTopic.erase(inputTopic.begin() + i);\n                        \t\t\t\t\tinputMessage.erase(inputMessage.begin() + i);\n                        \t\t\t\t\tif (inputTopic.empty()) \n                        {\n                            \t\t\t\t\t\tinputTopic.shrink_to_fit();\n                            \t\t\t\t\t\tinputMessage.shrink_to_fit();\n                            \t\t\t\t\t\n                        }\n                        \t\t\t\t\n                    }\n                    \t\t\t\n                }\n                \t\t\n            }\n            \t\n        }\n    }\n     else \n    {\n        \trTrig = false;\n        \tfor (uint8_t i = 0; i < inputTopic.size(); i++) \n        {\n            \t\tif (inputTopic[i] == topic) \n            {\n                \t\t\treceived = true;\n                \t\t\tmessage = inputMessage[i];\n                \t\t\tinputTopic.erase(inputTopic.begin() + i);\n                \t\t\tinputMessage.erase(inputMessage.begin() + i);\n                \t\t\tif (inputTopic.empty()) \n                {\n                    \t\t\t\tinputTopic.shrink_to_fit();\n                    \t\t\t\tinputMessage.shrink_to_fit();\n                    \t\t\t\n                }\n                \t\t\tbreak;\n                \t\t\n            }\n            \t\n        }\n        \tif (mqttClient.connected()) \n        {\n            \t\tif (!subscribed) \n            {\n                \t\t\tuint16_t packetId = mqttClient.subscribe(topic.c_str(), qos);\n                \t\t\tif (packetId > 0) \n                {\n                    \t\t\t\tsubscribed = true;\n                    \t\t\t\n                }\n                \t\t\n            }\n            \t\n        }\n         else \n        {\n            \t\tsubscribed = false;\n            \t\n        }\n    }\n}\nvoid pub(const bool &send, const String &topic, const String &message, const byte &qos, const bool &retain, bool &qosDelivered, uint16_t &packetId, bool &rTrig)\n{\n    if (send) \n    {\n        \tif (!rTrig) \n        {\n            \t\tpacketId = mqttClient.publish(topic.c_str(), qos, retain, message.c_str());\n            \t\tif (packetId > 0) \n            {\n                \t\t\trTrig = true;\n                \t\t\n            }\n            \t\n        }\n    }\n     else \n    {\n        \trTrig = false;\n        \tqosDelivered = false;\n    }\n    if (packetId > 1 && packetId == pubPacketId) \n    {\n        \tqosDelivered = true;\n        \tpacketId = 0;\n    }\n}"}]},{"name":"a21","nativeName":"a21","nativeKey":2519,"scope":"instance","section":"function","position":"neitral","nativePosition":"neitral","nativeHiddenInclude":false,"conditionType":"true","condition":"esp 32","source":"void onMqttPublish(uint16_t packetId)\n{\n    pubPacketId = packetId;\n}\nvoid sub(const String &topic, String &message, const byte &qos, bool &received, bool &subscribed, const bool &unsubscribe, bool &rTrig)\n{\n    received = false;\n    if (unsubscribe) \n    {\n        \tif (!rTrig) \n        {\n            \t\tuint16_t packetId = mqttClient.unsubscribe(topic.c_str());\n            \t\tif (packetId > 0) \n            {\n                \t\t\trTrig = true;\n                \t\t\tsubscribed = false;\n                \t\t\tfor (uint8_t i = 0; i < inputTopic.size(); i++) \n                {\n                    \t\t\t\tif (inputTopic[i] == topic) \n                    {\n                        \t\t\t\t\tinputTopic.erase(inputTopic.begin() + i);\n                        \t\t\t\t\tinputMessage.erase(inputMessage.begin() + i);\n                        \t\t\t\t\tif (inputTopic.empty()) \n                        {\n                            \t\t\t\t\t\tinputTopic.shrink_to_fit();\n                            \t\t\t\t\t\tinputMessage.shrink_to_fit();\n                            \t\t\t\t\t\n                        }\n                        \t\t\t\t\n                    }\n                    \t\t\t\n                }\n                \t\t\n            }\n            \t\n        }\n    }\n     else \n    {\n        \trTrig = false;\n        \tfor (uint8_t i = 0; i < inputTopic.size(); i++) \n        {\n            \t\tif (inputTopic[i] == topic) \n            {\n                \t\t\treceived = true;\n                \t\t\tmessage = inputMessage[i];\n                \t\t\tinputTopic.erase(inputTopic.begin() + i);\n                \t\t\tinputMessage.erase(inputMessage.begin() + i);\n                \t\t\tif (inputTopic.empty()) \n                {\n                    \t\t\t\tinputTopic.shrink_to_fit();\n                    \t\t\t\tinputMessage.shrink_to_fit();\n                    \t\t\t\n                }\n                \t\t\tbreak;\n                \t\t\n            }\n            \t\n        }\n        \tif (mqttClient.connected()) \n        {\n            \t\tif (!subscribed) \n            {\n                \t\t\tuint16_t packetId = mqttClient.subscribe(topic.c_str(), qos);\n                \t\t\tif (packetId > 0) \n                {\n                    \t\t\t\tsubscribed = true;\n                    \t\t\t\n                }\n                \t\t\n            }\n            \t\n        }\n         else \n        {\n            \t\tsubscribed = false;\n            \t\n        }\n    }\n}\nvoid pub(const bool &send, const String &topic, const String &message, const byte &qos, const bool &retain, bool &qosDelivered, uint16_t &packetId, bool &rTrig)\n{\n    if (send) \n    {\n        \tif (!rTrig) \n        {\n            \t\tpacketId = mqttClient.publish(topic.c_str(), qos, retain, message.c_str());\n            \t\tif (packetId > 0) \n            {\n                \t\t\trTrig = true;\n                \t\t\n            }\n            \t\n        }\n    }\n     else \n    {\n        \trTrig = false;\n        \tqosDelivered = false;\n    }\n    if (packetId > 1 && packetId == pubPacketId) \n    {\n        \tqosDelivered = true;\n        \tpacketId = 0;\n    }\n}\nvoid WiFiEvent(WiFiEvent_t event)\n{\n    if (event == SYSTEM_EVENT_STA_GOT_IP) connectToMqtt();\n    else if (event == SYSTEM_EVENT_STA_DISCONNECTED) mqttReconnectTimer.detach();\n}","nativeTokens":[{"text":"void onMqttPublish(uint16_t packetId)\n{\n    pubPacketId = packetId;\n}\nvoid sub(const String &topic, String &message, const byte &qos, bool &received, bool &subscribed, const bool &unsubscribe, bool &rTrig)\n{\n    received = false;\n    if (unsubscribe) \n    {\n        \tif (!rTrig) \n        {\n            \t\tuint16_t packetId = mqttClient.unsubscribe(topic.c_str());\n            \t\tif (packetId > 0) \n            {\n                \t\t\trTrig = true;\n                \t\t\tsubscribed = false;\n                \t\t\tfor (uint8_t i = 0; i < inputTopic.size(); i++) \n                {\n                    \t\t\t\tif (inputTopic[i] == topic) \n                    {\n                        \t\t\t\t\tinputTopic.erase(inputTopic.begin() + i);\n                        \t\t\t\t\tinputMessage.erase(inputMessage.begin() + i);\n                        \t\t\t\t\tif (inputTopic.empty()) \n                        {\n                            \t\t\t\t\t\tinputTopic.shrink_to_fit();\n                            \t\t\t\t\t\tinputMessage.shrink_to_fit();\n                            \t\t\t\t\t\n                        }\n                        \t\t\t\t\n                    }\n                    \t\t\t\n                }\n                \t\t\n            }\n            \t\n        }\n    }\n     else \n    {\n        \trTrig = false;\n        \tfor (uint8_t i = 0; i < inputTopic.size(); i++) \n        {\n            \t\tif (inputTopic[i] == topic) \n            {\n                \t\t\treceived = true;\n                \t\t\tmessage = inputMessage[i];\n                \t\t\tinputTopic.erase(inputTopic.begin() + i);\n                \t\t\tinputMessage.erase(inputMessage.begin() + i);\n                \t\t\tif (inputTopic.empty()) \n                {\n                    \t\t\t\tinputTopic.shrink_to_fit();\n                    \t\t\t\tinputMessage.shrink_to_fit();\n                    \t\t\t\n                }\n                \t\t\tbreak;\n                \t\t\n            }\n            \t\n        }\n        \tif (mqttClient.connected()) \n        {\n            \t\tif (!subscribed) \n            {\n                \t\t\tuint16_t packetId = mqttClient.subscribe(topic.c_str(), qos);\n                \t\t\tif (packetId > 0) \n                {\n                    \t\t\t\tsubscribed = true;\n                    \t\t\t\n                }\n                \t\t\n            }\n            \t\n        }\n         else \n        {\n            \t\tsubscribed = false;\n            \t\n        }\n    }\n}\nvoid pub(const bool &send, const String &topic, const String &message, const byte &qos, const bool &retain, bool &qosDelivered, uint16_t &packetId, bool &rTrig)\n{\n    if (send) \n    {\n        \tif (!rTrig) \n        {\n            \t\tpacketId = mqttClient.publish(topic.c_str(), qos, retain, message.c_str());\n            \t\tif (packetId > 0) \n            {\n                \t\t\trTrig = true;\n                \t\t\n            }\n            \t\n        }\n    }\n     else \n    {\n        \trTrig = false;\n        \tqosDelivered = false;\n    }\n    if (packetId > 1 && packetId == pubPacketId) \n    {\n        \tqosDelivered = true;\n        \tpacketId = 0;\n    }\n}\nvoid WiFiEvent(WiFiEvent_t event)\n{\n    if (event == SYSTEM_EVENT_STA_GOT_IP) connectToMqtt();\n    else if (event == SYSTEM_EVENT_STA_DISCONNECTED) mqttReconnectTimer.detach();\n}"}]}],"physicalPins":[],"temporary":[],"parameterOrder":{"library":["ubi_parameter_2","ubi_parameter_3","ubi_parameter_4","ubi_parameter_5","ubi_parameter_6","ubi_parameter_7","ubi_parameter_8","reconnectTime","keepAlive","cleanSession","willTopic","willMessageOnline","willMessageOffline","willRetain","willQos"],"view":[{"name":"ubi_parameter_2","altName":""},{"name":"ubi_parameter_3","altName":""},{"name":"ubi_parameter_4","altName":""},{"name":"ubi_parameter_5","altName":""},{"name":"ubi_parameter_6","altName":""},{"name":"ubi_parameter_7","altName":""},{"name":"ubi_parameter_8","altName":""},{"name":"reconnectTime","altName":""},{"name":"keepAlive","altName":""},{"name":"cleanSession","altName":""},{"name":"willTopic","altName":""},{"name":"willMessageOnline","altName":""},{"name":"willMessageOffline","altName":""},{"name":"willRetain","altName":""},{"name":"willQos","altName":""}]},"issues":[]},"multiple":false,"editableQuotedStrings":true,"complete":true,"issues":[],"sourceHash":"479d1b48","activeGeneration":{"board":"ESP8266","selection":{"ubi_parameter_2":true,"ubi_parameter_8":false},"active":[173,211,912,1091,2102,425,467,641],"inactive":[323,1017,1811,2519,446,592],"unresolved":[]},"checksum":"890b1465"}
