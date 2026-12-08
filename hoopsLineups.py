# -*- coding: utf-8 -*-
"""
Lineup tracker for Louisiana Tech men's basketball: who was on the floor, what each
player did, and how the score moved through the game.

Play-by-play comes from the latechsports.com box score, team colors and logos from
ESPN. Each game gets a page at html/stats/hoops/lineups/<season>/<game>.html
(stats.gtpdd.dog), and html/stats/hoops/lineups.html always shows the latest game.
Page templates live in lib/html/hoopsLineups/.

Run from the repo root:

    python hoopsLineups.py                        # the latest completed game
    python hoopsLineups.py --game 5               # the season's 6th game (negatives count back)
    python hoopsLineups.py --season 2025 --all    # every completed game of 2025-26
    python hoopsLineups.py --refresh              # refetch pages instead of using the cache
"""

####
# IMPORTS
####

import json
import os
import re
import shutil
from collections import Counter
from datetime import date, datetime
from html import escape as html_escape
from pathlib import Path
from string import Template
from zoneinfo import ZoneInfo

import numpy as np
import requests
from PIL import Image

from lib.common import nuxtPayload, screenshotPage
from lib.fbCommon import (LOGO_DIR, assetSlug, downloadLogo, hexLuminance, previewMetaTags,
                          publishAsset, readJsGlobal, trimmedLogo, writeJsGlobal)
from statsIndex import writeStatsIndex

####
# CONSTANTS
####

# Athletics site and the sport's pages on it
SITE = 'https://latechsports.com'
SPORT_SLUG = 'mens-basketball'
# Sidearm serves its team logos from this CDN, given the path the box score lists
SIDEARM_CDN = 'https://dxbhsrqyrr690.cloudfront.net/sidearm.nextgen.sites/latechsports.com'
# Requests identify as a normal desktop browser
UA = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
                    'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'}

# ESPN endpoints, for team colors and logos
ESPN_TEAM = 'latech'
ESPN_TECH_ID = '2348'
ESPN_SCHEDULE_URL = ('https://site.api.espn.com/apis/site/v2/sports/basketball/'
                     'mens-college-basketball/teams/{}/schedule?season={}')
ESPN_SUMMARY_URL = ('https://site.api.espn.com/apis/site/v2/sports/basketball/'
                    'mens-college-basketball/summary?event={}')

# Game dates and times are shown in Central time
TIMEZONE = ZoneInfo('America/Chicago')
# Schedules are cached for a few hours; finished box scores never change, so they're kept for good
CACHE_DIR = 'tmp/hoopsLineups'
SCHEDULE_CACHE_HOURS = 3
# Opponent logos for the game strip come from Sidearm, kept apart from the shared ESPN logo cache
STRIP_LOGO_CACHE = os.path.join(CACHE_DIR, 'logos')
STRIP_LOGO_SUBDIR = 'schedule'

# Box score sides, and the key each team sits under in the box score
SIDES = ('away', 'home')
TEAM_KEYS = {'away': 'visitingTeam', 'home': 'homeTeam'}

# Regulation periods when the box score doesn't say: two halves for the men
REGULATION_PERIODS = 2

# Points for each made-shot type; anything else made is a two
POINTS = {'3PTR': 3, 'FT': 1}

# Team colors: fallbacks, and the limits that keep both readable on a white card
FALLBACK_COLORS = {'tech': '#003087', 'other': '#5f6570'}
MAX_LUMINANCE = 170                   # brighter colors vanish against white
MIN_COLOR_DISTANCE = 90               # closer than this and the two teams look alike
MAX_ACCENT_LUMINANCE = 235            # second colors (for scoring runs) just have to show up against white
MIN_ACCENT_DISTANCE = 60              # a second color sits apart from its own team's main color, so it can be closer
ACCENT_TINT = 0.5                     # without a usable second color, the main one is lightened this much

# Site and file locations
HOME_URL = 'https://gtpdd.dog'
SITE_URL = 'https://stats.gtpdd.dog'  # the published root of html/stats/
TWITTER_HANDLE = '@gotechplsdntdie'
HTML_DIR = 'html/stats'               # shared by several gtpdd stat pages
SITE_SECTION = 'hoops'                # the page publishes under stats.gtpdd.dog/hoops/
PAGE_DIR = os.path.join(HTML_DIR, SITE_SECTION)
ASSET_DIR_NAME = 'lineups'            # this page's own files, grouped beside it
ASSET_DIR = os.path.join(PAGE_DIR, ASSET_DIR_NAME)
ASSET_URL = f"{SITE_URL}/{SITE_SECTION}/{ASSET_DIR_NAME}"
LOGO_WEB_DIR = os.path.join(ASSET_DIR, 'logo')
WEB_IMG_DIR = os.path.join(ASSET_DIR, 'img')
LOGO_HEIGHT = 160                     # published at 2x the scoreboard's drawn height
GTPDD_LOGO = 'img/gtpdd_logo.png'     # the footer logo, published alongside the page
PAGE_FILENAME = 'lineups.html'        # always the latest game
CSS_FILENAME = 'hoopsLineups.css'
CSS_OVERRIDES = ''                    # extra rules added to the end of the published stylesheet
JS_FILENAME = 'hoopsLineups.js'
MANIFEST_FILENAME = 'manifest.js'     # each season's schedule, for the game strip
GAME_GLOBAL = 'GTPDD_HOOPS_GAME'
MANIFEST_GLOBAL = 'GTPDD_HOOPS_GAMES'
EYEBROW = "Louisiana Tech Men's Basketball"  # the line above the page title
PREVIEW_SIZE = (1200, 630)            # a summary_large_image card

# The page background: seamless maple boards in the tones of Tech's floor, drawn at 2x and shown at half size
WOOD_FILENAME = 'wood.jpg'
WOOD_SIZE = (1600, 576)               # 16 boards tall, each 36px here and 18px on the page
WOOD_BOARDS = 16
WOOD_TONES = ['#ead3ae', '#e4c79c', '#dcbb8c', '#e8cda6', '#d9b88a', '#efd9b6', '#e1c294']
WOOD_JOINTS = (2, 4)                  # boards per row, so each runs roughly 400-800px
WOOD_SEED = 2348                      # a fixed seed draws the same floor every run

# Page skeleton, stylesheet and script live in lib/html/hoopsLineups/
TEMPLATE_DIR = 'lib/html/hoopsLineups'
PAGE_TEMPLATE = os.path.join(TEMPLATE_DIR, 'page.html')
PAGE_CSS = os.path.join(TEMPLATE_DIR, CSS_FILENAME)
PAGE_JS = os.path.join(TEMPLATE_DIR, JS_FILENAME)

# The stats.gtpdd.dog index card: the latest game's rotation, screenshotted into an image beside the page
CARD_TEMPLATE = os.path.join(TEMPLATE_DIR, 'card.html')
CARD_HTML = 'out/html/hoopsLineupsCard.html'  # the filled template, kept only for the screenshot
CARD_FILENAME = 'card.jpg'
CARD_SIZE = (1200, 630)               # the same shape as the link-preview cards
CARD_SCALE = 2                        # shot at 2x and scaled down, for crisp text
CARD_ROWS_PX = 420                    # about how much height the player rows get
CARD_ON_COURT = '#003087'             # the card's floor-time bars, in Tech navy

# Comment blocks written at the top of the data files
GAME_JS_HEADER = "// One game for hoops/lineups.html. Generated by hoopsLineups.py -- rerun it to rebuild."
MANIFEST_JS_HEADER = "// Each season's schedule for the game strip, newest season first. Generated -- don't edit."


####
# WOOD FLOOR
####

def circularBlur(noise, sigma):
    # Smooths each row of noise along its length with a Gaussian that wraps around the ends
    freqs = np.fft.rfftfreq(noise.shape[1])
    return np.fft.irfft(np.fft.rfft(noise, axis=1) * np.exp(-2 * (np.pi * freqs * sigma) ** 2), n=noise.shape[1], axis=1)


def writeWoodTile():
    # Draws the hardwood tile: rows of boards in varied tones with faint grain, seamless at every edge
    rng = np.random.default_rng(WOOD_SEED)
    w, h = WOOD_SIZE
    boardH = h // WOOD_BOARDS
    tones = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in WOOD_TONES], float)
    img = np.zeros((h, w, 3))
    for row in range(WOOD_BOARDS):
        # Boards of roughly even length laid from a random start; the one crossing the tile's edge wraps around
        lengths = rng.uniform(0.7, 1.3, rng.integers(WOOD_JOINTS[0], WOOD_JOINTS[1] + 1))
        joints = np.sort((rng.integers(w) + np.cumsum(lengths / lengths.sum() * w)).astype(int) % w)
        board = np.searchsorted(joints, np.arange(w), side='right') % len(joints)
        for b in range(len(joints)):
            cols = board == b
            # Each board a little lighter or darker than its tone, without shifting its hue
            color = tones[rng.integers(len(tones))] * rng.normal(1, 0.015)
            # Long soft streaks plus faint finer ones, so each board has its own grain
            grain = circularBlur(rng.normal(size=(boardH, w)), 60) * 60 + circularBlur(rng.normal(size=(boardH, w)), 4) * 4
            img[row * boardH:(row + 1) * boardH, cols] = color + grain[:, cols, None]
        # A faint seam along the top of each board and at each board end
        img[row * boardH:row * boardH + 2] -= 16
        for x in joints:
            img[row * boardH:(row + 1) * boardH, x:x + 2] -= 14
    os.makedirs(WEB_IMG_DIR, exist_ok=True)
    path = os.path.join(WEB_IMG_DIR, WOOD_FILENAME)
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path, quality=85)
    return path


####
# SEASONS
####

def currentSeason(today=None):
    # Seasons are named for the year they start; July onward counts toward the coming one
    today = today or date.today()
    return today.year if today.month >= 7 else today.year - 1


def seasonSlug(season):
    # 2025 -> '2025-26', as latechsports.com names its basketball seasons
    return f"{season}-{str(season + 1)[-2:]}"


####
# SIDEARM FEEDS
####

def fetchText(url, max_age_hours=None, refresh=False):
    # A page from the cache when fresh enough (max_age_hours=None keeps it forever), else from the site
    name = re.sub(r'[^0-9A-Za-z]+', '_', url.split(SITE, 1)[-1]).strip('_') + '.html'
    path = os.path.join(CACHE_DIR, name)
    if not refresh and os.path.isfile(path):
        age = datetime.now().timestamp() - os.path.getmtime(path)
        if max_age_hours is None or age < max_age_hours * 3600:
            with open(path) as f:
                return f.read()

    r = requests.get(url, headers=UA, timeout=30)
    r.raise_for_status()
    os.makedirs(CACHE_DIR, exist_ok=True)
    with open(path, 'w') as f:
        f.write(r.text)
    return r.text


def findDicts(o, keys):
    # Every dict in a nested payload that has all of keys; stops descending once one matches
    found = []
    if isinstance(o, dict):
        if keys <= o.keys():
            return [o]
        for v in o.values():
            found += findDicts(v, keys)
    elif isinstance(o, list):
        for v in o:
            found += findDicts(v, keys)
    return found


def seasonEvents(season, refresh=False):
    # Every game on the season's schedule, played or not, in date order
    url = f'{SITE}/sports/{SPORT_SLUG}/schedule/{seasonSlug(season)}'
    # A finished season's schedule never changes, so it's kept for good
    maxAge = None if season < currentSeason() else SCHEDULE_CACHE_HOURS
    payload = nuxtPayload(fetchText(url, maxAge, refresh))
    # The same event shows up in several parts of the page, so key them by id
    events = {e.get('id'): e for e in findDicts(payload, {'game_state', 'opponent', 'date', 'result'})}
    return sorted(events.values(), key=lambda e: e.get('date') or '')


def slot(value):
    # A payload field as a dict; empty payload slots hold -1 (unplayed games' results, missing logos)
    return value if isinstance(value, dict) else {}


def eventResult(event):
    # A schedule event's result block, empty for games not yet played
    return slot(event.get('result'))


def completedGames(events):
    # The schedule events with a box score, in date order
    return [e for e in events
            if isinstance(eventResult(e).get('boxscore'), dict) and e['result']['boxscore'].get('url')]


def boxScore(event, refresh=False):
    # The box score behind a schedule event: rosters, starters and every play
    url = SITE + event['result']['boxscore']['url']
    # A box score is only safe to keep for good once the game is over
    final = event.get('game_state_display') == 'GAMECOMPLETE'
    payload = nuxtPayload(fetchText(url, None if final else SCHEDULE_CACHE_HOURS, refresh))
    boxes = findDicts(payload, {'periodsWithPlays', 'homeTeam', 'visitingTeam'})
    if not boxes:
        raise ValueError(f"{url} has no play-by-play; did the site change?")
    return boxes[0]


####
# ESPN FEEDS
####

def espnJson(url):
    # GETs an ESPN endpoint as JSON
    r = requests.get(url, timeout=20)
    r.raise_for_status()
    return r.json()


def espnTeams(season, day):
    # ESPN's names, colors and logos for both teams of the Tech game on day, keyed 'tech'/'other'
    try:
        schedule = espnJson(ESPN_SCHEDULE_URL.format(ESPN_TEAM, season + 1))
        # ESPN dates are UTC, so convert to Central before comparing days
        game_id = next((e['id'] for e in schedule.get('events', [])
                        if datetime.fromisoformat(e['date'].replace('Z', '+00:00'))
                        .astimezone(TIMEZONE).date().isoformat() == day), None)
        if game_id is None:
            print(f"ESPN has no Louisiana Tech game on {day}; using fallback colors.")
            return {}
        summary = espnJson(ESPN_SUMMARY_URL.format(game_id))
    except Exception as e:
        print(f"Could not read ESPN ({type(e).__name__}: {e}); using fallback colors.")
        return {}

    teams = {}
    for entry in summary.get('boxscore', {}).get('teams', []):
        t = entry['team']
        teams['tech' if t['id'] == ESPN_TECH_ID else 'other'] = {
            'name': t.get('location') or t.get('displayName'),
            'abbr': t.get('abbreviation'),
            'color': '#' + t['color'] if t.get('color') else None,
            'alt': '#' + t['alternateColor'] if t.get('alternateColor') else None,
            'logo': t.get('logo'),
        }
    return teams


####
# TEAM COLORS & LOGOS
####

def colorDistance(a, b):
    # Plain RGB distance between two #RRGGBB colors
    rgb = lambda h: [int(h.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)]
    return sum((x - y) ** 2 for x, y in zip(rgb(a), rgb(b))) ** 0.5


def readable(color):
    # True when a color shows up well on the white cards
    return bool(color) and hexLuminance(color) <= MAX_LUMINANCE


def pickColors(tech, other):
    # One color per team: readable on white, and different enough from each other
    techColor = next((c for c in (tech.get('color'), tech.get('alt')) if readable(c)),
                     FALLBACK_COLORS['tech'])
    # The opponent gives way when the two teams wear similar colors
    for c in (other.get('color'), other.get('alt'), FALLBACK_COLORS['other']):
        if readable(c) and colorDistance(c, techColor) >= MIN_COLOR_DISTANCE:
            return techColor, c
    return techColor, FALLBACK_COLORS['other']


def tint(color, amount):
    # Blends a #RRGGBB color toward white by amount (0-1)
    rgb = [int(color.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)]
    return '#' + ''.join(f"{round(c + (255 - c) * amount):02x}" for c in rgb)


def pickAccent(info, color):
    # A team's second color for its scoring runs: whichever ESPN color isn't its main one, else a tint of the main
    for c in (info.get('color'), info.get('alt')):
        # Near-white vanishes on the page, and a near-twin of the main color says nothing new
        if c and c.lower() != color.lower() and hexLuminance(c) <= MAX_ACCENT_LUMINANCE \
                and colorDistance(c, color) >= MIN_ACCENT_DISTANCE:
            return c
    return tint(color, ACCENT_TINT)


def publishLogo(name, url, cacheDir=LOGO_DIR, subdir=''):
    # Caches a team's logo in cacheDir, then publishes a trimmed copy under logo/<subdir>; returns its link from the asset folder
    cache = os.path.join(cacheDir, f"{name}.png")
    if not os.path.isfile(cache) and not (url and downloadLogo(url, cache, name)):
        return None
    img = trimmedLogo(cache)
    if img is None:
        return None
    # Sized by height, so square marks and wide wordmarks sit alike on the scoreboard
    img.thumbnail((LOGO_HEIGHT * 3, LOGO_HEIGHT), Image.LANCZOS)
    webDir = os.path.join(LOGO_WEB_DIR, subdir)
    os.makedirs(webDir, exist_ok=True)
    filename = assetSlug(name) + '.png'
    img.save(os.path.join(webDir, filename))
    return '/'.join(part for part in ('logo', subdir, filename) if part)


####
# PLAYERS
####

# Name parts that stay upper case: suffixes and initials like DJ or AJ
UPPER_PARTS = {'II', 'III', 'IV', 'V'}


def titleWord(word):
    # 'MCDONALD' -> 'McDonald', 'DJ' -> 'DJ', 'JR.' -> 'Jr.'
    if word in UPPER_PARTS or re.fullmatch(r'[A-Z]J', word):
        return word
    word = word.capitalize()
    if word.startswith('Mc') and len(word) > 2:
        word = 'Mc' + word[2:].capitalize()
    # Capitalize after hyphens and apostrophes too (O'Neal, Smith-Jones)
    return re.sub(r"([-'])(\w)", lambda m: m.group(1) + m.group(2).upper(), word)


def displayName(player):
    # A player's 'First Last' name, from the roster link when there is one, else the 'LAST,FIRST' check name
    if player.get('playerFirstLastName'):
        return player['playerFirstLastName']
    last, _, first = player['checkName'].partition(',')
    return ' '.join(titleWord(w) for w in f"{first} {last}".split())


def inferStarters(players, plays):
    # Fallback when the box score's starter flags don't name five: whoever acted before first subbing in
    starters = []
    seen = set()
    for p in plays:
        name = p['name']
        if name in seen or name == 'TEAM':
            continue
        seen.add(name)
        if not (p['action'] == 'SUB' and p['type'] == 'IN'):
            starters.append(name)
    return [n for n in starters if n in players][:5]


####
# GAME DATA
####

def periodLayout(box):
    # Start and length (in seconds of game time) of every period played, with its label
    rules = (box.get('venue') or {}).get('rules') or {}
    regulation = int(rules.get('periods') or REGULATION_PERIODS)
    minutes = int(rules.get('minutes') or (20 if regulation == 2 else 10))
    ot_minutes = int(rules.get('minutesOfOvertime') or 5)
    periods, start = [], 0
    for i in range(len(box['periodsWithPlays'])):
        if i < regulation:
            label = f"{i + 1}H" if regulation == 2 else f"Q{i + 1}"
            length = minutes * 60
        else:
            ot = i - regulation + 1
            label = 'OT' if ot == 1 else f"{ot}OT"
            length = ot_minutes * 60
        periods.append({'label': label, 'start': start, 'length': length})
        start += length
    return periods


def gamePlays(box, periods):
    # Every play in feed order, timed in seconds since tip-off
    plays = []
    for period, block in zip(periods, box['periodsWithPlays']):
        for p in block['plays']:
            mins, _, secs = (p.get('time') or '0:00').partition(':')
            clock = int(mins or 0) * 60 + int(secs or 0)
            plays.append({'t': period['start'] + period['length'] - clock,
                          'side': 'home' if p.get('isHomeTeam') else 'away',
                          'name': p.get('checkname') or 'TEAM',
                          'action': (p.get('action') or '').upper(),
                          'type': (p.get('type') or '').upper()})
    return plays


def shotEvent(play, made):
    # A field goal or free throw as the page draws it: [t, kind, made, shot type]
    if play['type'] == '3PTR':
        return [play['t'], 'FG3', made, '3PTR']
    return [play['t'], 'FG2', made, play['type'] or 'SHOT']


def buildGame(box, periods, plays):
    # Lineup stints, per-player events and the running score, from one pass over the plays
    length = periods[-1]['start'] + periods[-1]['length']
    teams = {}
    for side in SIDES:
        roster = [p for p in box[TEAM_KEYS[side]]['players'] if p.get('checkName') not in (None, 'TEAM')]
        teams[side] = {p['checkName']: {'name': displayName(p), 'num': p.get('uniform', ''),
                                        'starter': p.get('gameStarted') == '1',
                                        'stints': [], 'events': [], 'pts': 0}
                       for p in roster}
        # Five starters from the box score, or worked out from the plays if it doesn't flag five
        if sum(p['starter'] for p in teams[side].values()) != 5:
            starters = inferStarters(teams[side], [p for p in plays if p['side'] == side])
            for name, p in teams[side].items():
                p['starter'] = name in starters

    # Who's on the floor: name -> their open stint, [start, end, +/-]
    onCourt = {side: {n: [0, None, 0] for n, p in teams[side].items() if p['starter']} for side in SIDES}
    # Stints closed at this very second, still credited if a basket lands mid-substitution
    leaving = {side: [] for side in SIDES}
    score = {'away': 0, 'home': 0}
    scores = [[0, 0, 0, None, '']]
    fouls = Counter()
    lastT = 0

    for play in plays:
        side, name, t = play['side'], play['name'], play['t']
        other = 'home' if side == 'away' else 'away'
        if t != lastT:
            leaving, lastT = {s: [] for s in SIDES}, t
        if name == 'TEAM':
            continue
        # Someone missing from the roster still gets a row
        player = teams[side].setdefault(name, {'name': displayName({'checkName': name}), 'num': '',
                                               'starter': False, 'stints': [], 'events': [], 'pts': 0})

        # Substitutions open and close stints
        if play['action'] == 'SUB':
            if play['type'] == 'IN' and name not in onCourt[side]:
                onCourt[side][name] = [t, None, 0]
            elif play['type'] == 'OUT' and name in onCourt[side]:
                stint = onCourt[side].pop(name)
                stint[1] = t
                leaving[side].append(stint)
                # A zero-length stint still counts when a free throw landed during it
                if t > stint[0] or stint[2]:
                    player['stints'].append(stint)
            continue

        # Made shots move the score and every on-court player's +/-
        if play['action'] == 'GOOD':
            pts = POINTS.get(play['type'], 2)
            score[side] += pts
            player['pts'] += pts
            for s, change in ((side, pts), (other, -pts)):
                # Feeds sometimes log a free throw between a SUB OUT and its SUB IN; the leaver still counts
                stints = list(onCourt[s].values())
                stints += leaving[s][:max(0, 5 - len(stints))]
                for stint in stints:
                    stint[2] += change
            scores.append([t, score['away'], score['home'], side,
                           f"{player['name']} {shotLabel(play['type'], pts)}"])

        # Everything else becomes a marker on the player's row
        events = player['events']
        if play['action'] in ('GOOD', 'MISS') and play['type'] == 'FT':
            # Free throws at the same moment group into one 'made/attempted' marker
            made = int(play['action'] == 'GOOD')
            if events and events[-1][1] == 'FT' and events[-1][0] == t:
                events[-1][2] += made
                events[-1][3] += 1
            else:
                events.append([t, 'FT', made, 1])
        elif play['action'] in ('GOOD', 'MISS'):
            events.append(shotEvent(play, int(play['action'] == 'GOOD')))
        elif play['action'] == 'REBOUND':
            events.append([t, 'REB', play['type']])
        elif play['action'] == 'FOUL':
            fouls[(side, name)] += 1
            events.append([t, 'PF', fouls[(side, name)]])
        elif play['action'] in ('ASSIST', 'TURNOVER', 'STEAL', 'BLOCK'):
            events.append([t, {'ASSIST': 'AST', 'TURNOVER': 'TO', 'STEAL': 'STL', 'BLOCK': 'BLK'}[play['action']]])

    # Close out whoever was on the floor at the final horn
    for side in SIDES:
        for name, stint in onCourt[side].items():
            stint[1] = length
            if length > stint[0]:
                teams[side][name]['stints'].append(stint)

    return teams, scores, length


def shotLabel(shotType, pts):
    # 'LAYUP' -> 'layup', '3PTR' -> '3-pointer', for the score tracker's play text
    if pts == 3:
        return '3-pointer'
    if shotType == 'FT':
        return 'free throw'
    return {'TIPIN': 'tip-in', 'JUMPER': 'jumper'}.get(shotType, shotType.lower() or 'basket')


def mergeStints(stints):
    # Joins stints where a player checked out and straight back in, so each run on the floor is one bar
    merged = []
    for s, e, pm in sorted(stints):
        if merged and merged[-1][1] >= s:
            merged[-1][1] = max(merged[-1][1], e)
            merged[-1][2] += pm
        else:
            merged.append([s, e, pm])
    return merged


def playerRows(players):
    # Players who saw the floor or the stat sheet: starters first, then the bench by minutes
    rows = []
    for p in players.values():
        if not p['stints'] and not p['events']:
            continue
        stints = mergeStints(p['stints'])
        rows.append({'name': p['name'], 'num': p['num'], 'starter': p['starter'],
                     'secs': sum(e - s for s, e, _ in stints), 'pts': p['pts'],
                     'pm': sum(pm for _, _, pm in stints), 'stints': stints, 'events': p['events']})
    starters = sorted((r for r in rows if r['starter']), key=lambda r: r['num'])
    bench = sorted((r for r in rows if not r['starter']), key=lambda r: -r['secs'])
    return starters + bench


def gameRecord(season, event, box):
    # Packages one game as the page reads it
    periods = periodLayout(box)
    plays = gamePlays(box, periods)
    teams, scores, length = buildGame(box, periods, plays)

    # Tech's side, then ESPN's names, colors and logos for each team
    techSide = 'away' if box['visitingTeam'].get('isTenantTeam') else 'home'
    day = (event.get('date') or box.get('gameDate') or '')[:10]
    espn = espnTeams(season, day)
    techColor, otherColor = pickColors(espn.get('tech', {}), espn.get('other', {}))

    sides = {}
    for side in SIDES:
        team = box[TEAM_KEYS[side]]
        isTech = side == techSide
        info = espn.get('tech' if isTech else 'other', {})
        name = info.get('name') or team.get('name')
        logoUrl = info.get('logo') or (SIDEARM_CDN + team['logo'] if team.get('logo') else None)
        final = int(team.get('scoreSummary', {}).get('score') or scores[-1][1 if side == 'away' else 2])
        color = techColor if isTech else otherColor
        sides[side] = {'name': name, 'abbr': info.get('abbr') or team.get('id', '')[:4].upper(),
                       'tech': isTech, 'record': (team.get('record') or '').split(',')[0],
                       'color': color, 'accent': pickAccent(info, color),
                       'logo': publishLogo(name, logoUrl), 'score': final,
                       'players': playerRows(teams[side])}

    # Shout if the plays don't add up to the final score
    tracked = {'away': scores[-1][1], 'home': scores[-1][2]}
    for side in SIDES:
        if tracked[side] != sides[side]['score']:
            print(f"Warning: plays give {sides[side]['name']} {tracked[side]}, "
                  f"the box score says {sides[side]['score']}.")

    # Labels for the page title, the terminal summary and the strip's fallbacks
    when = datetime.fromisoformat(day)
    tech, other = sides[techSide], sides['home' if techSide == 'away' else 'away']
    result = 'W' if tech['score'] > other['score'] else 'L'
    venue = box.get('venue') or {}
    where = 'vs' if venue.get('isNeutral') or techSide == 'home' else 'at'
    slug = event['result']['boxscore']['url'].rstrip('/').split('/')[-3]
    return {
        'id': str(event.get('id')),
        'season': seasonSlug(season),
        'href': f"{seasonSlug(season)}/{day}-{slug}.html",
        'date': day,
        'dateLabel': f"{when:%B} {when.day}, {when.year}",
        'label': f"{when:%b} {when.day} {where} {other['name']} ({result} {tech['score']}-{other['score']})",
        'venue': venue.get('location') or '',
        'attendance': venue.get('attendance') or '',
        'length': length,
        'periods': periods,
        'teams': sides,
        'scores': scores,
    }


####
# WEB PAGE
####

def gameJs(game):
    # Lays out a game file by hand, one line per player and score, so it stays readable
    out = ['{']
    for key in ('id', 'season', 'href', 'date', 'dateLabel', 'label', 'venue', 'attendance', 'length'):
        out.append(f'  {json.dumps(key)}: {json.dumps(game[key])},')
    out.append('  "periods": ' + json.dumps(game['periods']) + ',')
    out.append('  "teams": {')
    for si, side in enumerate(SIDES):
        team = {k: v for k, v in game['teams'][side].items() if k != 'players'}
        out.append(f'    "{side}": ' + json.dumps(team)[:-1] + ', "players": [')
        players = game['teams'][side]['players']
        out += ['      ' + json.dumps(p) + (',' if i < len(players) - 1 else '') for i, p in enumerate(players)]
        out.append('    ]}' + (',' if si == 0 else ''))
    out.append('  },')
    out.append('  "scores": [')
    out += ['    ' + json.dumps(s) + (',' if i < len(game['scores']) - 1 else '')
            for i, s in enumerate(game['scores'])]
    out += ['  ]', '}']
    return '\n'.join(out)


def tipTime(when):
    # 19:00 -> '7 PM CT', 18:30 -> '6:30 PM CT'
    minutes = f":{when.minute:02d}" if when.minute else ''
    return f"{when.hour % 12 or 12}{minutes} {'PM' if when.hour >= 12 else 'AM'} CT"


def scheduleEntry(event, href, logos):
    # One game on the strip: home or away, the opponent's logo, and the result or the tip time
    opp = slot(event.get('opponent'))
    name = opp.get('title') or 'TBA'
    # Each opponent's logo is published once per run, however many times they're played
    if name not in logos:
        logos[name] = publishLogo(name, slot(opp.get('image')).get('fullpath'),
                                  STRIP_LOGO_CACHE, STRIP_LOGO_SUBDIR)
    # Sidearm lists tip times in Central already
    when = datetime.fromisoformat(event['date'])
    entry = {'id': str(event.get('id')), 'date': when.date().isoformat(),
             'at': '@' if event.get('at_vs') == 'at' else 'vs', 'opponent': name,
             'logo': logos[name], 'day': f"{when:%b} {when.day}", 'href': href}
    # Played games show Tech's result; the rest show when they tip
    result = eventResult(event)
    if result.get('team_score') and result.get('opponent_score'):
        entry['result'] = result.get('status') or ''
        entry['score'] = f"{result['team_score']}-{result['opponent_score']}"
    else:
        entry['time'] = 'TBA' if event.get('tbd') else tipTime(when)
    return entry


def pageEntry(game):
    # A strip entry built from a game page, for a game that's missing from the schedule
    tech = next(t for t in game['teams'].values() if t['tech'])
    other = next(t for t in game['teams'].values() if not t['tech'])
    when = datetime.fromisoformat(game['date'])
    return {'id': game['id'], 'date': game['date'], 'at': '@' if ' at ' in game['label'] else 'vs',
            'opponent': other['name'], 'logo': other['logo'], 'day': f"{when:%b} {when.day}",
            'href': game['href'], 'result': 'W' if tech['score'] > other['score'] else 'L',
            'score': f"{tech['score']}-{other['score']}"}


def writeManifest(season, events):
    # Rebuilds every season's strip from its schedule, linked to the game pages on disk; returns the newest page's href
    schedules, newest, logos = {}, None, {}
    for slug in sorted(os.listdir(ASSET_DIR) if os.path.isdir(ASSET_DIR) else []):
        folder = os.path.join(ASSET_DIR, slug)
        if not re.fullmatch(r'\d{4}-\d{2}', slug) or not os.path.isdir(folder):
            continue
        # The season's built pages, keyed by schedule event id
        pages = {}
        for fn in sorted(os.listdir(folder)):
            if fn.endswith('.js'):
                g = readJsGlobal(os.path.join(folder, fn), GAME_GLOBAL)
                pages[g['id']] = g
                if newest is None or g['date'] > newest['date']:
                    newest = g
        if not pages:
            continue

        # This run's season uses the schedule already fetched; past seasons come from the cache
        try:
            seasonEv = events if slug == seasonSlug(season) else seasonEvents(int(slug[:4]))
        except requests.RequestException as e:
            print(f"Could not read the {slug} schedule ({type(e).__name__}: {e}); showing only its built games.")
            seasonEv = []
        entries = [scheduleEntry(e, pages.get(str(e.get('id')), {}).get('href'), logos) for e in seasonEv]
        # A page whose game has dropped off the schedule still gets a spot
        listed = {e['id'] for e in entries}
        entries += [pageEntry(g) for gid, g in pages.items() if gid not in listed]
        schedules[slug] = sorted(entries, key=lambda e: e['date'])

    years = sorted(schedules, reverse=True)
    path = os.path.join(ASSET_DIR, MANIFEST_FILENAME)
    writeJsGlobal(path, MANIFEST_GLOBAL, {'years': years, 'games': schedules}, header=MANIFEST_JS_HEADER)
    return newest['href'] if newest else None


def fillPage(game, root, gameSrc, footerHref):
    # Fills the page template for one game; root is the asset folder's path from the page
    other = next(t for t in game['teams'].values() if not t['tech'])
    away, home = game['teams']['away'], game['teams']['home']
    title = f"{away['name']} {away['score']}, {home['name']} {home['score']} | Lineup Tracker"
    description = (f"Every Louisiana Tech and {other['name']} lineup from {game['dateLabel']}, "
                   f"with each player's minutes, +/- and plays, and the score throughout.")
    pageUrl = f"{ASSET_URL}/{game['href']}"
    cardImage = f"{ASSET_URL}/{game['href'][:-len('.html')]}.jpg"

    # The gtpdd logo closes out the page and doubles as the tab icon
    esc = lambda text: html_escape(str(text), quote=True)
    footerLogo = (f"<img src='{esc(footerHref)}' alt='gtpdd' width='160'>" if footerHref else 'gtpdd')
    icon = f"<link rel='icon' href='{esc(footerHref)}'>\n" if footerHref else ''

    with open(PAGE_TEMPLATE) as f:
        template = Template(f.read())
    # substitute, not safe_substitute: an unfilled placeholder fails the run instead of shipping
    return template.substitute(
        title=esc(title),
        eyebrow=esc(EYEBROW),
        headLinks=(previewMetaTags(title, description, pageUrl, cardImage,
                                   twitter_handle=TWITTER_HANDLE) + icon).rstrip('\n'),
        root=esc(root),
        current=esc(game['href']),
        cssHref=esc(root + CSS_FILENAME),
        manifestSrc=esc(root + MANIFEST_FILENAME),
        gameSrc=esc(gameSrc),
        jsSrc=esc(root + JS_FILENAME),
        homeUrl=esc(HOME_URL),
        statsUrl=esc(SITE_URL + '/'),
        footerLogo=footerLogo,
    )


def writeGame(game, preview=True):
    # Writes one game's data file, page and link-preview image into html/stats/hoops/lineups/<season>/
    base = os.path.join(ASSET_DIR, game['href'][:-len('.html')])
    os.makedirs(os.path.dirname(base), exist_ok=True)
    writeJsGlobal(base + '.js', GAME_GLOBAL, game, header=GAME_JS_HEADER, dumps=gameJs)

    # Shared files: stylesheet, script and the gtpdd logo
    with open(PAGE_CSS) as f:
        css = f.read()
    # Any overrides go last, so they win over the shared rules
    with open(os.path.join(ASSET_DIR, CSS_FILENAME), 'w') as f:
        f.write(css + CSS_OVERRIDES)
    shutil.copyfile(PAGE_JS, os.path.join(ASSET_DIR, JS_FILENAME))
    writeWoodTile()
    gtpdd = publishAsset(GTPDD_LOGO, WEB_IMG_DIR)

    # The page sits a folder below the asset root, beside its data file
    with open(base + '.html', 'w') as f:
        f.write(fillPage(game, '../', os.path.basename(base) + '.js', '../' + gtpdd if gtpdd else None))
    print(f"Wrote {base}.html")

    # Link-preview image: a shot of the scoreboard and score tracker
    if preview and screenshotPage(base + '.html', base + '.jpg', PREVIEW_SIZE):
        print(f"Wrote {base}.jpg")
    return base + '.html'


def writeLatest(game):
    # html/stats/hoops/lineups.html: the same page for the latest game, linking into the asset folder
    root = ASSET_DIR_NAME + '/'
    gtpdd = publishAsset(GTPDD_LOGO, WEB_IMG_DIR)
    path = os.path.join(PAGE_DIR, PAGE_FILENAME)
    with open(path, 'w') as f:
        f.write(fillPage(game, root, root + game['href'][:-len('.html')] + '.js',
                         root + gtpdd if gtpdd else None))
    print(f"Wrote {path}")
    return path


####
# INDEX CARD
####

def cardScoreboard(game):
    # Away on the left, home on the right: logo and score, with the loser's score grayed and FINAL between
    away, home = game['teams']['away'], game['teams']['home']

    def side(team, other, where):
        # One team's half of the scoreboard; its logo sits on the outside edge, or its abbreviation without one
        logo = team.get('logo')
        mark = (f"<img src='{Path(ASSET_DIR, logo).resolve().as_uri()}' alt=''>"
                if logo and os.path.isfile(os.path.join(ASSET_DIR, logo))
                else f"<div class='pts'>{html_escape(team['abbr'])}</div>")
        lost = ' lost' if team['score'] < other['score'] else ''
        pts = f"<div class='pts{lost}'>{team['score']}</div>"
        inner = mark + pts if where == 'away' else pts + mark
        return f"<div class='side {where}'>{inner}</div>"

    when = datetime.strptime(game['date'], '%Y-%m-%d')
    mid = f"<div class='mid'><div class='final'>FINAL</div>{when:%b} {when.day}</div>"
    return side(away, home, 'away') + mid + side(home, away, 'home')


def cardRows(game):
    # One bar per Tech player who played, starters first, filled for each stint on the floor, then their points
    tech = next(t for t in game['teams'].values() if t['tech'])
    played = [p for p in tech['players'] if p['secs'] > 0]
    starters = [p for p in played if p['starter']]
    bench = [p for p in played if not p['starter']]
    total = game['length'] or sum(p['length'] for p in game['periods'])
    pct = lambda secs: f"{secs / total * 100:.3f}%"
    # Period breaks after the opening tip, drawn through every lane
    dividers = ''.join(f"<div class='divider' style='left:{pct(p['start'])}'></div>"
                       for p in game['periods'] if p['start'] > 0)

    rows = []
    for i, p in enumerate(starters + bench):
        stints = ''.join(f"<div class='stint' style='left:{pct(s[0])};width:{pct(s[1] - s[0])}'></div>"
                         for s in p['stints'])
        # A little space between the starters and the bench
        gap = ' gap' if bench and starters and i == len(starters) else ''
        rows.append(f"<div class='row{gap}'><div class='num'>#{html_escape(str(p['num']))}</div>"
                    f"<div class='lane'>{stints}{dividers}</div>"
                    f"<div class='player-pts'>{p['pts']}</div></div>")
    labels = ''.join(f"<span style='left:{pct(p['start'] + p['length'] / 2)}'>{html_escape(p['label'])}</span>"
                     for p in game['periods'])
    return rows, labels


def writeIndexCard(game):
    # Renders the index card image from the game's rotation; returns its filename, or None without Chrome
    rows, labels = cardRows(game)
    # Rows share the space evenly, capped so a short bench doesn't get giant bars
    row_px = min(56, CARD_ROWS_PX / (len(rows) + 0.5))
    # The card sits on the same hardwood as the pages, drawn first if this run hasn't made it yet
    wood = os.path.join(WEB_IMG_DIR, WOOD_FILENAME)
    if not os.path.isfile(wood):
        writeWoodTile()
    with open(CARD_TEMPLATE) as f:
        template = Template(f.read())
    os.makedirs(os.path.dirname(CARD_HTML), exist_ok=True)
    with open(CARD_HTML, 'w') as f:
        f.write(template.substitute(
            scoreboard=cardScoreboard(game), periodLabels=labels, rows='\n'.join(rows),
            woodUrl=Path(wood).resolve().as_uri(), onCourt=CARD_ON_COURT,
            rowHeight=f"{row_px:.0f}px", numSize=f"{min(30, row_px * 0.6):.0f}px",
            groupGap=f"{row_px * 0.35:.0f}px"))
    # The stats index falls back to the link-preview image when there's no card
    dest = os.path.join(ASSET_DIR, CARD_FILENAME)
    if screenshotPage(CARD_HTML, dest, size=CARD_SIZE, scale=CARD_SCALE, query='') is None:
        return None
    print(f"Wrote {dest}")
    return CARD_FILENAME


####
# MAIN
####

def printGame(game):
    # Terminal summary: the final, then each team's minutes, points and +/-
    print(f"\n{game['label']}  ({game['dateLabel']}, {len(game['periods'])} periods)")
    for side in SIDES:
        team = game['teams'][side]
        print(f"  {team['name']} {team['score']}")
        for p in team['players']:
            m, s = divmod(p['secs'], 60)
            print(f"    {'*' if p['starter'] else ' '} {p['name']:<24} {m:>2}:{s:02d}  "
                  f"{p['pts']:>2} pts  {p['pm']:+d}")


def hoopsLineups(season=None, gameNum=-1, allGames=False, refresh=False, preview=True):
    # Builds the page for one game (or all of them) and points hoops/lineups.html at the latest
    season = currentSeason() if season is None else season
    events = seasonEvents(season, refresh)
    games = completedGames(events)
    # Before the season tips off, fall back to last season's games
    if not games and season == currentSeason():
        print(f"No {seasonSlug(season)} box scores yet; using {seasonSlug(season - 1)}.")
        season -= 1
        events = seasonEvents(season, refresh)
        games = completedGames(events)
    if not games:
        raise SystemExit(f"No box scores found for {seasonSlug(season)}.")

    picked = games if allGames else [games[gameNum]]
    built = []
    for event in picked:
        game = gameRecord(season, event, boxScore(event, refresh))
        printGame(game)
        writeGame(game, preview)
        built.append(game)

    # The root page follows the newest game on file
    newest = writeManifest(season, events)
    latest = readJsGlobal(os.path.join(ASSET_DIR, newest[:-len('.html')] + '.js'), GAME_GLOBAL)
    writeLatest(latest)
    # Refresh this page's card on the stats.gtpdd.dog landing page, with its own card image
    writeIndexCard(latest)
    writeStatsIndex()
    return built


####
# COMMAND LINE
####

if __name__ == '__main__':
    import argparse

    parser = argparse.ArgumentParser(
        description="Lineup tracker pages for Louisiana Tech men's basketball games.")
    parser.add_argument('--season', type=int,
                        help="Season by its starting year, e.g. 2025 for 2025-26 (default: current)")
    parser.add_argument('--game', type=int, default=-1,
                        help="Game index in the season's completed games; negatives count back (default: -1)")
    parser.add_argument('--all', action='store_true', help="Build every completed game of the season")
    parser.add_argument('--refresh', action='store_true', help="Refetch pages instead of using the cache")
    parser.add_argument('--no-preview', action='store_true', help="Skip the link-preview screenshots")
    args = parser.parse_args()

    hoopsLineups(season=args.season, gameNum=args.game, allGames=args.all,
                 refresh=args.refresh, preview=not args.no_preview)
