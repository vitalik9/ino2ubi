#include <Arduino.h>
bool Demand; // in
bool Level; // out
int Analog; // out
void setup(){pinMode(PA0,INPUT); pinMode(PB0,OUTPUT);}
void loop(){Level=digitalRead(PA0); Analog=analogRead(PA1); digitalWrite(PB0,Demand);}
