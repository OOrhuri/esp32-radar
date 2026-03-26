import machine
import time
from machine import Pin, I2C
import ssd1306

# HC-SR04
TRIG = Pin(5, Pin.OUT)
ECHO = Pin(18, Pin.IN)

# OLED I2C
i2c = I2C(0, sda=Pin(21), scl=Pin(22), freq=400000)
oled = ssd1306.SSD1306_I2C(128, 64, i2c)

MAX_DIST = 400  # cm


def measure_distance():
    TRIG.off()
    time.sleep_us(2)
    TRIG.on()
    time.sleep_us(10)
    TRIG.off()

    duration = machine.time_pulse_us(ECHO, 1, 30000)
    if duration < 0:
        return -1
    distance = duration * 0.0343 / 2
    if distance > MAX_DIST:
        return -1
    return round(distance, 1)


def draw_oled(dist):
    oled.fill(0)
    oled.text("ESP32 Radar", 20, 0)

    if dist == -1:
        oled.text("OUT OF RANGE", 10, 25)
    else:
        oled.text("{} cm".format(dist), 35, 25)
        bar_width = int((dist / MAX_DIST) * 120)
        oled.fill_rect(4, 45, bar_width, 10, 1)
        oled.rect(4, 45, 120, 10, 1)

    oled.show()


while True:
    dist = measure_distance()
    draw_oled(dist)

    if dist == -1:
        print("D:-1")
    else:
        print("D:{}".format(dist))

    time.sleep_ms(100)
