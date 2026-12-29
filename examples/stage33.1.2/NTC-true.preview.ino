// Реконструкция INO по выбранным нативным условиям FLProg
int ana_in; // in: 
float out_T; // out: 
bool out_E; // out: Err
byte out_C; // out: Code
float B = 4300.0; // par: B | description: B 25/100 из даташита
float Ra = 9.53; // par: Ra | description: Сопротивление второго плеча делителя, кОм (см. схему)
float R25 = 10.0; // par: R25 | description: Сопротивление при 25С, кОм, из даташита.
int ADC_res = 1023; // par: ADC_res | description: Разрешение АЦП
bool NTC_connection = false; // par: NTC_connection
bool Diagnostics = true; // par: Diagnostics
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
bool ntcError = (ana_in <= (ADC_res * 0.01)) ||
                (ana_in >= (ADC_res * 0.99));

out_E = ntcError;

if (!ntcError)
{
    out_T = temp_compute(ana_in);
}
out_C = (ana_in <= (ADC_res * 0.01))
          ? (NTC_connection ? 2 : 1)
          : ((ana_in >= (ADC_res * 0.99))
          ? (NTC_connection ? 1 : 2)
          : 0);
}