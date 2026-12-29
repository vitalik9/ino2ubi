#include <Arduino.h>
#include <RT_HW_LCD44780.h>
bool io_898;
char io_1217;
uint8_t ITJ_data_VERIFY1[8] = {0};
bool ITJ_valid_VERIFY1 = false;
bool ITJ_loaded_VERIFY1 = false;
bool ITJ_pending_VERIFY1 = false;
bool ITJ_parseChar(const char* bits, uint8_t* data)
{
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
ITJ_valid_VERIFY1 = ITJ_parseChar(
    "00000,01010,11111,11111,11111,01110,00100,00000",
    ITJ_data_VERIFY1
);

ITJ_loaded_VERIFY1 = false;
}
void loop(){
{
    static bool ITJ_prevReload_VERIFY1 = false;

    bool reloadNow = io_898;

    if (reloadNow && !ITJ_prevReload_VERIFY1)
    {
        ITJ_pending_VERIFY1 = true;
    }

    ITJ_prevReload_VERIFY1 = reloadNow;
}
{
    uint8_t lcd = 1;
    uint8_t slot = 0;
    uint8_t activeLCD = 0;

    static uint8_t lastActive = 0;
    static uint32_t activeSince = 0;

    io_1217 = ' ';

    if (RT_HW_lcd44780.checkNum(lcd))
    {
        auto* base = RT_HW_lcd44780.ptr[lcd];
        uint8_t lcdDir = base->dir;

        if (lcdDir != 90 && lcdDir != 60)
        {
            ITJ_loaded_VERIFY1 = false;
        }

        if (lcdDir == 90 && base->extEN)
        {
            activeLCD = lcd;
        }
        else if (lcdDir == 60 &&
                 (base->mi == 'I' || base->mi == 'i'))
        {
            for (uint8_t n = 1; n <= 15; n++)
            {
                if (!RT_HW_lcd44780.checkNum(n))
                    continue;

                auto* dev = RT_HW_lcd44780.ptr[n];

                if (dev->mi == base->mi &&
                    dev->dvI.addr == base->dvI.addr &&
                    dev->dvI.bus == base->dvI.bus &&
                    dev->dvI.expander == base->dvI.expander &&
                    dev->dvI.channel == base->dvI.channel &&
                    dev->dir == 90 &&
                    dev->extEN)
                {
                    activeLCD = n;
                    break;
                }
            }
        }

        if (activeLCD != lastActive)
        {
            lastActive = activeLCD;
            activeSince = millis();
        }

        if (ITJ_valid_VERIFY1 && slot < 8)
        {
            if (activeLCD != 0 &&
                (uint32_t)(millis() - activeSince) >= 5 &&
                (!ITJ_loaded_VERIFY1 ||
                  ITJ_pending_VERIFY1) &&
                RT_HW_lcd44780.getBusy(activeLCD))
            {
                bool ok = RT_HW_lcd44780.deviceSend(
                    activeLCD, 1,
                    0x40 | (slot << 3), 'I', 50
                );

                for (uint8_t i = 0; i < 8 && ok; i++)
                {
                    ok = RT_HW_lcd44780.deviceSend(
                        activeLCD, 1,
                        ITJ_data_VERIFY1[i],
                        'D', 50
                    );

                    if (RT_HW_lcd44780.ptr[activeLCD]->codeErr)
                        ok = false;
                }

                bool restored = RT_HW_lcd44780.deviceSend(
                    activeLCD, 1, 0x80, 'I', 50
                );

                ITJ_loaded_VERIFY1 =
                    ok && restored &&
                    !RT_HW_lcd44780.ptr[activeLCD]->codeErr;

                if (ITJ_loaded_VERIFY1)
                {
                    ITJ_pending_VERIFY1 = false;
                }

                RT_HW_lcd44780.clearBusy(activeLCD);
            }

            if (ITJ_loaded_VERIFY1)
            {
                io_1217 = (char)slot;
            }
        }
    }
    else
    {
        ITJ_loaded_VERIFY1 = false;
        lastActive = 0;
    }
}
}
