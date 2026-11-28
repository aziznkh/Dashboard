# Weather (Open-Meteo)

The Weather widget uses [Open-Meteo](https://open-meteo.com): open-source weather APIs that need
no key or account. They are free for non-commercial use (about 10,000 calls a day). The data is
CC BY 4.0, so each widget credits "Open-Meteo".

The browser never calls Open-Meteo directly; the page's Content-Security-Policy only allows the
dashboard's own server. The Worker proxies two endpoints, for signed-in screens only:

| Dashboard endpoint | Upstream | Notes |
|---|---|---|
| `/api/data/weather/search?name=` | `geocoding-api.open-meteo.com/v1/search` | City search for the widget settings: name, region, country, coordinates. |
| `/api/data/weather/current?latitude=&longitude=&units=` | `api.open-meteo.com/v1/forecast` | Current temperature, feels-like, humidity, wind, WMO weather code, day/night; today's high, low, rain chance, sunrise and sunset. `units=imperial` gives °F and mph. |

- **Caching:** answers are cached for 5 minutes and shared across tenants, since the weather in
  a city is the same for everyone.
- **Refresh:** the widget refreshes every 15 minutes by default, which is how often Open-Meteo
  updates current conditions.
- **Validation:** coordinates are range-checked, and the city name must be 2–60 characters.
