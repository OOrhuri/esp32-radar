import pygame
import serial
import math
import time
import threading

# --- הגדרות ---
PORT = "COM11"
BAUD = 115200
MAX_DIST = 400  # ס"מ

WIDTH, HEIGHT = 800, 800
CENTER = (WIDTH // 2, HEIGHT // 2)
RADIUS = 340

# צבעים
BG         = (0, 8, 0)
GREEN      = (0, 255, 70)
GREEN_DIM  = (0, 80, 20)
GREEN_DARK = (0, 30, 10)
RED        = (255, 50, 50)

# --- מצב משותף ---
latest_dist = -1
serial_ok = False
lock = threading.Lock()

def serial_reader():
    global latest_dist, serial_ok
    while True:
        try:
            with serial.Serial(PORT, BAUD, timeout=1) as ser:
                serial_ok = True
                while True:
                    line = ser.readline().decode("utf-8", errors="ignore").strip()
                    if line.startswith("D:"):
                        try:
                            with lock:
                                latest_dist = float(line[2:])
                        except ValueError:
                            pass
        except Exception:
            serial_ok = False
            time.sleep(2)

class Ping:
    """עיגול מתרחב כשמגלים אובייקט"""
    def __init__(self, radius_px):
        self.target_r = radius_px   # מרחק האובייקט בפיקסלים
        self.ring_r = 0             # רדיוס הטבעת המתרחבת
        self.alpha = 255
        self.alive = True

    def update(self):
        self.ring_r += 3
        self.alpha = max(0, self.alpha - 4)
        if self.alpha == 0:
            self.alive = False

    def draw(self, surface):
        if not self.alive:
            return
        # נקודת האובייקט (קבועה)
        bx = CENTER[0]
        by = CENTER[1] - self.target_r
        a = int(255 * (1 - (self.ring_r / (RADIUS + 50))))
        a = max(0, min(255, a))
        color = (255, max(0, 50 - self.ring_r // 4), 0)
        pygame.draw.circle(surface, color, (bx, by), 8)
        pygame.draw.circle(surface, (0, min(255, a), 0), (bx, by), self.ring_r, 1)


def dist_to_px(dist):
    if dist <= 0 or dist > MAX_DIST:
        return -1
    return int((dist / MAX_DIST) * RADIUS)


def draw_background(surface, font_small):
    surface.fill(BG)

    # עיגולי טווח
    for i in range(1, 5):
        r = int(RADIUS * i / 4)
        pygame.draw.circle(surface, GREEN_DARK, CENTER, r, 1)
        label = font_small.render(f"{int(MAX_DIST * i / 4)}cm", True, GREEN_DIM)
        surface.blit(label, (CENTER[0] + r + 4, CENTER[1] - 10))

    # קווי כיוון (כמו מצפן)
    for angle in range(0, 360, 30):
        rad = math.radians(angle)
        x1 = CENTER[0] + int(RADIUS * 0.93 * math.cos(rad))
        y1 = CENTER[1] - int(RADIUS * 0.93 * math.sin(rad))
        x2 = CENTER[0] + int(RADIUS * math.cos(rad))
        y2 = CENTER[1] - int(RADIUS * math.sin(rad))
        pygame.draw.line(surface, GREEN_DIM, (x1, y1), (x2, y2), 1)

    # עיגול חיצוני
    pygame.draw.circle(surface, GREEN, CENTER, RADIUS, 2)

    # קו הקדימה (כיוון החיישן - למעלה)
    pygame.draw.line(surface, GREEN, CENTER,
                     (CENTER[0], CENTER[1] - RADIUS), 2)

    # נקודת מרכז
    pygame.draw.circle(surface, GREEN, CENTER, 5)

    # תוויות כיוון
    dirs = {90: "FWD", 270: "BACK", 0: "R", 180: "L"}
    for angle, label in dirs.items():
        rad = math.radians(angle)
        x = CENTER[0] + int((RADIUS + 20) * math.cos(rad))
        y = CENTER[1] - int((RADIUS + 20) * math.sin(rad))
        lbl = font_small.render(label, True, GREEN_DIM)
        surface.blit(lbl, (x - lbl.get_width() // 2, y - lbl.get_height() // 2))


def main():
    pygame.init()
    screen = pygame.display.set_mode((WIDTH, HEIGHT))
    pygame.display.set_caption("SONAR SYSTEM - ESP32")
    clock = pygame.time.Clock()

    font_big   = pygame.font.SysFont("Courier New", 22, bold=True)
    font_small = pygame.font.SysFont("Courier New", 13)
    font_title = pygame.font.SysFont("Courier New", 28, bold=True)

    t = threading.Thread(target=serial_reader, daemon=True)
    t.start()

    pings = []
    last_dist = -1
    ping_cooldown = 0

    running = True
    while running:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                running = False
            if event.type == pygame.KEYDOWN and event.key == pygame.K_ESCAPE:
                running = False

        with lock:
            dist = latest_dist

        px = dist_to_px(dist)

        # צור ping חדש אם המרחק השתנה משמעותית
        ping_cooldown = max(0, ping_cooldown - 1)
        if px > 0 and ping_cooldown == 0:
            if abs(dist - last_dist) > 5 or last_dist == -1:
                pings.append(Ping(px))
                last_dist = dist
                ping_cooldown = 8

        # עדכן pings
        for p in pings:
            p.update()
        pings = [p for p in pings if p.alive]

        # ציור
        draw_background(screen, font_small)

        for p in pings:
            p.draw(screen)

        # כותרת
        title = font_title.render("[ SONAR SYSTEM ]", True, GREEN)
        screen.blit(title, (WIDTH // 2 - title.get_width() // 2, 14))

        # מרחק
        if dist == -1:
            dist_txt = "OUT OF RANGE"
            dist_color = GREEN_DIM
        else:
            dist_txt = f"{dist:.1f} cm"
            dist_color = GREEN

        d_lbl = font_big.render("DIST:", True, GREEN_DIM)
        d_val = font_big.render(dist_txt, True, dist_color)
        screen.blit(d_lbl, (20, 20))
        screen.blit(d_val, (95, 20))

        # סטטוס
        conn_txt = "SENSOR: ONLINE" if serial_ok else "SENSOR: NO SIGNAL"
        conn_col = GREEN if serial_ok else RED
        conn = font_small.render(conn_txt, True, conn_col)
        screen.blit(conn, (20, HEIGHT - 30))

        pygame.display.flip()
        clock.tick(60)

    pygame.quit()

if __name__ == "__main__":
    main()
