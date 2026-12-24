/*
Название блока: MatrixIsolation
Проверка независимости двухмерного массива двух экземпляров блока.
Вход Write (bool) разрешает запись InputValue (int) в элемент Matrix[1][2].
Выход Result (int) показывает сохранённое значение, при запуске 6.
При Write=false элемент сохраняет последнее значение. Аппаратные ресурсы отсутствуют.
*/
#include <Arduino.h>
int Matrix[2][3] = {{1, 2, 3}, {4, 5, 6}};
bool Write = false; // in
int InputValue = 0; // in
int Result = 0; // out
void setup() {}
void loop() {
    if (Write) Matrix[1][2] = InputValue;
    Result = Matrix[1][2];
}
