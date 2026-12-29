// Реконструкция из UBI/UBL
String Text = "abc"; // par: Text
const char* identity(const char* p) { return p; }

void setup() {

}
void loop() {
const char* value = identity(Text);
String copy(Text);
Serial.print(value);
Serial.print(copy);
Serial.print(F(Text));
Serial.print("literal");

}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[],"visibility":[],"parameters":{"Text":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false,"nativeLiteralString":true}}},"codeParts":[],"checksum":"1e7667fa"}
