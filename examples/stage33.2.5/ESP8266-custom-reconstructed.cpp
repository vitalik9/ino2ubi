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



}