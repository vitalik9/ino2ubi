#include <Arduino.h>
int io_574;
float io_702;
bool io_634;
byte io_778;
float temp_compute_VERIFY1(int in);
float temp_compute_VERIFY1(int in) {
{
  bool __ino2ubi_numeric_NTC_connection = false;
  float __ino2ubi_numeric_Ra = 9.53;
  int __ino2ubi_numeric_ADC_res = 1023;
  float __ino2ubi_numeric_R25 = 10.0;
  float __ino2ubi_numeric_B = 4300.0;
float Rt;

    if (__ino2ubi_numeric_NTC_connection) {
        Rt = float(__ino2ubi_numeric_Ra) * float(in) / (float(__ino2ubi_numeric_ADC_res) - float(in));
    }
    else {
        Rt = (float(__ino2ubi_numeric_Ra) * float(__ino2ubi_numeric_ADC_res) / float(in)) - float(__ino2ubi_numeric_Ra);
    }

    float ln = log(Rt / float(__ino2ubi_numeric_R25));
    float T = (1.0 / ((ln / float(__ino2ubi_numeric_B)) + 0.003354016434)) - 273.15;

    return T;
}
}


void setup(){
{

}

}
void loop(){
bool ntcError_VERIFY1 = (io_574 <= (1023 * 0.01)) ||
                (io_574 >= (1023 * 0.99));

io_634 = ntcError_VERIFY1;

if (!ntcError_VERIFY1)
{
    io_702 = temp_compute_VERIFY1(io_574);
}

io_778 = (io_574 <= (1023 * 0.01))
          ? (false ? 2 : 1)
          : ((io_574 >= (1023 * 0.99))
          ? (false ? 1 : 2)
          : 0);

{
// FLProg · Фрагмент UBI 627 · Нативное условие UBI · none · см. «Код и условия»
// FLProg · DiagnosticsCode · DiagnosticsEnabled · true · см. «Код и условия»
}

}
