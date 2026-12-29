#include <Arduino.h>
#include <RT_HW_LCD44780.h>
bool io_640;
char io_1000;
uint8_t ITJ_data_VERIFY1[8] = {0};
bool ITJ_valid_VERIFY1 = false;
bool ITJ_loaded_VERIFY1 = false;
bool ITJ_pending_VERIFY1 = false;
bool ITJ_parseChar_VERIFY1(const char* bits, uint8_t* data);
bool ITJ_parseChar_VERIFY1(const char* bits, uint8_t* data) {
if (!bits || !data) return false;

    for (uint8_t row = 0; row < 8; row++)
    {
        uint8_t value = 0;

        for (uint8_t col = 0; col < 5; col++)
        {
            if (*bits != '0' && *bits != '1')
                return false;

            value = (value << 1) | (*bits - '0');
            bits++;
        }

        data[row] = value;

        if (row < 7)
        {
            if (*bits != ',') return false;
            bits++;
        }
    }

    return *bits == '\0';
}


void setup(){
{
{
  String __ino2ubi_string_Char_Bits = "00000,01010,11111,11111,11111,01110,00100,00000";
ITJ_valid_VERIFY1 = ITJ_parseChar_VERIFY1(
    __ino2ubi_string_Char_Bits,
    ITJ_data_VERIFY1
);

ITJ_loaded_VERIFY1 = false;
}
}

}
void loop(){
{
    static bool ITJ_prevReload_VERIFY1 = false;

    bool reloadNow_VERIFY1 = io_640;

    if (reloadNow_VERIFY1 && !ITJ_prevReload_VERIFY1)
    {
        ITJ_pending_VERIFY1 = true;
    }

    ITJ_prevReload_VERIFY1 = reloadNow_VERIFY1;
}

{
    uint8_t lcd_VERIFY1 = 1;
    uint8_t slot_VERIFY1 = 0;
    uint8_t activeLCD_VERIFY1 = 0;

    static uint8_t lastActive_VERIFY1 = 0;
    static uint32_t activeSince_VERIFY1 = 0;

    io_1000 = ' ';

    if (RT_HW_lcd44780.checkNum(lcd_VERIFY1))
    {
        auto* base_VERIFY1 = RT_HW_lcd44780.ptr[lcd_VERIFY1];
        uint8_t lcdDir_VERIFY1 = base_VERIFY1->dir;

        if (lcdDir_VERIFY1 != 90 && lcdDir_VERIFY1 != 60)
        {
            ITJ_loaded_VERIFY1 = false;
        }

        if (lcdDir_VERIFY1 == 90 && base_VERIFY1->extEN)
        {
            activeLCD_VERIFY1 = lcd_VERIFY1;
        }
        else if (lcdDir_VERIFY1 == 60 &&
                 (base_VERIFY1->mi == 'I' || base_VERIFY1->mi == 'i'))
        {
            for (uint8_t n_VERIFY1 = 1; n_VERIFY1 <= 15; n_VERIFY1++)
            {
                if (!RT_HW_lcd44780.checkNum(n_VERIFY1))
                    continue;

                auto* dev_VERIFY1 = RT_HW_lcd44780.ptr[n_VERIFY1];

                if (dev_VERIFY1->mi == base_VERIFY1->mi &&
                    dev_VERIFY1->dvI.addr == base_VERIFY1->dvI.addr &&
                    dev_VERIFY1->dvI.bus == base_VERIFY1->dvI.bus &&
                    dev_VERIFY1->dvI.expander == base_VERIFY1->dvI.expander &&
                    dev_VERIFY1->dvI.channel == base_VERIFY1->dvI.channel &&
                    dev_VERIFY1->dir == 90 &&
                    dev_VERIFY1->extEN)
                {
                    activeLCD_VERIFY1 = n_VERIFY1;
                    break;
                }
            }
        }

        if (activeLCD_VERIFY1 != lastActive_VERIFY1)
        {
            lastActive_VERIFY1 = activeLCD_VERIFY1;
            activeSince_VERIFY1 = millis();
        }

        if (ITJ_valid_VERIFY1 && slot_VERIFY1 < 8)
        {
            if (activeLCD_VERIFY1 != 0 &&
                (uint32_t)(millis() - activeSince_VERIFY1) >= 5 &&
                (!ITJ_loaded_VERIFY1 ||
                  ITJ_pending_VERIFY1) &&
                RT_HW_lcd44780.getBusy(activeLCD_VERIFY1))
            {
                bool ok_VERIFY1 = RT_HW_lcd44780.deviceSend(
                    activeLCD_VERIFY1, 1,
                    0x40 | (slot_VERIFY1 << 3), 'I', 50
                );

                for (uint8_t i_VERIFY1 = 0; i_VERIFY1 < 8 && ok_VERIFY1; i_VERIFY1++)
                {
                    ok_VERIFY1 = RT_HW_lcd44780.deviceSend(
                        activeLCD_VERIFY1, 1,
                        ITJ_data_VERIFY1[i_VERIFY1],
                        'D', 50
                    );

                    if (RT_HW_lcd44780.ptr[activeLCD_VERIFY1]->codeErr)
                        ok_VERIFY1 = false;
                }

                bool restored_VERIFY1 = RT_HW_lcd44780.deviceSend(
                    activeLCD_VERIFY1, 1, 0x80, 'I', 50
                );

                ITJ_loaded_VERIFY1 =
                    ok_VERIFY1 && restored_VERIFY1 &&
                    !RT_HW_lcd44780.ptr[activeLCD_VERIFY1]->codeErr;

                if (ITJ_loaded_VERIFY1)
                {
                    ITJ_pending_VERIFY1 = false;
                }

                RT_HW_lcd44780.clearBusy(activeLCD_VERIFY1);
            }

            if (ITJ_loaded_VERIFY1)
            {
                io_1000 = (char)slot_VERIFY1;
            }
        }
    }
    else
    {
        ITJ_loaded_VERIFY1 = false;
        lastActive_VERIFY1 = 0;
    }
}

{
// FLProg · CharReload · Reload_Enabled · true · см. «Код и условия»
// FLProg · CharLoop · Нативное условие UBI · none · см. «Код и условия»
}

}
