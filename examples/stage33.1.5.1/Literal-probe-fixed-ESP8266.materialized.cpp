#include <Arduino.h>
const char* identity_VERIFY1(const char* p);
const char* identity_VERIFY1(const char* p) {
return p;
}


void setup(){
{

}

}
void loop(){
{
const char* value = identity_VERIFY1("abc");
String copy("abc");
Serial.print(value);
Serial.print(copy);
Serial.print(F("abc"));
Serial.print("literal");
}

}
