"""Complete English WMO weather interpretation code mapping and severity helpers."""

WMO_CODES: dict[int, tuple[str, str]] = {
    0: ("Clear sky", "☀️"),
    1: ("Mainly clear", "🌤️"),
    2: ("Partly cloudy", "⛅"),
    3: ("Overcast", "☁️"),
    45: ("Foggy", "🌫️"),
    48: ("Depositing rime fog", "🌫️"),
    51: ("Light drizzle", "🌦️"),
    53: ("Moderate drizzle", "🌦️"),
    55: ("Dense drizzle", "🌧️"),
    56: ("Light freezing drizzle", "🌧️"),
    57: ("Dense freezing drizzle", "🌧️"),
    61: ("Slight rain", "🌦️"),
    63: ("Moderate rain", "🌧️"),
    65: ("Heavy rain", "🌧️"),
    66: ("Light freezing rain", "🌧️"),
    67: ("Heavy freezing rain", "🌧️"),
    71: ("Slight snowfall", "🌨️"),
    73: ("Moderate snowfall", "🌨️"),
    75: ("Heavy snowfall", "❄️"),
    77: ("Snow grains", "🌨️"),
    80: ("Slight rain showers", "🌦️"),
    81: ("Moderate rain showers", "🌧️"),
    82: ("Violent rain showers", "⛈️"),
    85: ("Slight snow showers", "🌨️"),
    86: ("Heavy snow showers", "❄️"),
    95: ("Thunderstorm", "⛈️"),
    96: ("Thunderstorm with slight hail", "⛈️"),
    99: ("Thunderstorm with heavy hail", "⛈️"),
}

SEVERE_WMO_CODES: frozenset[int] = frozenset({63, 65, 67, 75, 81, 82, 95, 96, 99})

_DEFAULT_DESCRIPTION = ("Variable weather", "🌤️")


def describe_wmo_code(code: int | None) -> tuple[str, str]:
    """Return (English description, emoji) for a WMO weather interpretation code."""
    if code is None:
        return _DEFAULT_DESCRIPTION
    return WMO_CODES.get(int(code), _DEFAULT_DESCRIPTION)


def is_severe_wmo_code(code: int | None) -> bool:
    """Return True when a WMO code represents moderate-to-severe hazard weather."""
    if code is None:
        return False
    return int(code) in SEVERE_WMO_CODES


def wmo_severity_rank(code: int | None) -> int:
    """Return a relative severity rank so summaries highlight the most notable condition."""
    if code is None:
        return -1
    c = int(code)
    if c in {99, 96, 95, 82}:
        return 6
    if c in {67, 65, 75, 86}:
        return 5
    if c in {63, 81}:
        return 4
    if c in {55, 57, 61, 66, 73, 80, 85}:
        return 3
    if c in {51, 53, 56, 71, 77}:
        return 2
    if c in {45, 48, 3}:
        return 1
    return 0
