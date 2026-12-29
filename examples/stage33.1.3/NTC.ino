// Реконструкция из UBI/UBL
// Условия и разделы генерации восстановлены в метаданных INO и доступны на вкладке «Код и условия».
int ana_in; // in: 
float out_T; // out: 
bool out_E; // out: Err
byte out_C; // out: Code | visible: Diagnostics == true
float B = 4300.0; // par: B | description: B 25/100 из даташита
float Ra = 9.53; // par: Ra | description: Сопротивление второго плеча делителя, кОм (см. схему)
float R25 = 10.0; // par: R25 | description: Сопротивление при 25С, кОм, из даташита.
int ADC_res = 1023; // par: ADC_res | description: Разрешение АЦП
bool NTC_connection = false; // par: NTC_connection
bool Diagnostics = false; // par: Diagnostics
float temp_compute ( int in ){
    float Rt;

    if (NTC_connection) {
        Rt = float(Ra) * float(in) / (float(ADC_res) - float(in));
    }
    else {
        Rt = (float(Ra) * float(ADC_res) / float(in)) - float(Ra);
    }

    float ln = log(Rt / float(R25));
    float T = (1.0 / ((ln / float(B)) + 0.003354016434)) - 273.15;

    return T;
}
void setup() {

}
void loop() {
// FLProg · Фрагмент UBI 627 · Нативное условие UBI · none · см. «Код и условия»
// FLProg · DiagnosticsCode · DiagnosticsEnabled · true · см. «Код и условия»
}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"DiagnosticsEnabled","scope":"common","parts":[{"parameter":"Diagnostics","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true}],"visibility":[{"name":"out_C","role":"output","type":"byte","condition":"DiagnosticsEnabled","conditionType":"true","visible":"Diagnostics == true"}],"parameters":{"B":{"type":"float","fields":{"scope":"common","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"Ra":{"type":"float","fields":{"scope":"common","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"R25":{"type":"float","fields":{"scope":"common","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ADC_res":{"type":"int","fields":{"scope":"common","species":"select","choices":[{"value":"1023","label":"1023 AVR"},{"value":"1024","label":"1024 ESP8266"},{"value":"4095","label":"4095 ESP32 & STM"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"NTC_connection":{"type":"bool","fields":{"scope":"common","species":"select","choices":[{"value":true,"label":"NTC to GND"},{"value":false,"label":"NTC to VCC"}],"folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"Diagnostics":{"type":"bool","fields":{"scope":"common","species":"checkbox","checkboxText":"Enable diagnostics","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}}},"codeParts":[{"name":"Фрагмент UBI 627","section":"loop","position":"insert","scope":"instance","source":"bool ntcError = (ana_in <= (ADC_res * 0.01)) ||\n                (ana_in >= (ADC_res * 0.99));\n\nout_E = ntcError;\n\nif (!ntcError)\n{\n    out_T = temp_compute(ana_in);\n}","conditionType":"none","nativeKey":627},{"name":"DiagnosticsCode","section":"loop","position":"insert","scope":"instance","source":"out_C = (ana_in <= (ADC_res * 0.01))\n          ? (NTC_connection ? 2 : 1)\n          : ((ana_in >= (ADC_res * 0.99))\n          ? (NTC_connection ? 1 : 2)\n          : 0);","conditionType":"true","condition":"DiagnosticsEnabled","nativeKey":847}],"checksum":"c1e9c72b"}
