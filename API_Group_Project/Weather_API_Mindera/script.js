const API_KEY = "ac2f241c0e464c9185e134413260511";

const form = document.querySelector("#weather-form");
const locationInput = document.querySelector("#location-input");
const searchButton = document.querySelector("#search-button");
const statusMessage = document.querySelector("#status");
const weatherResult = document.querySelector("#weather-result");
const alternatives = document.querySelector("#alternatives");
const weatherBackground = document.querySelector(".weather-background");

const WEATHER_BACKGROUND_VIDEOS = {
  cloudy: "img/cloudy.mp4",
  cold: "img/ice.mp4",
  icy: "img/ice.mp4",
  rain: "img/rain.mp4",
  snow: "img/snow.mp4",
  sunny: "img/sun.mp4"
};

const LIMITS = {
  minTemperature: 5,
  maxTemperature: 22,
  maxWind: 25,
  maxRain: 0.5
};

const UNSUITABLE_CONDITIONS = [
  "rain", "snow", "sleet", "thunder", "blizzard", "freezing fog", "ice pellets"
];

let cityDataPromise;

// Event listener for form submission
form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const query = locationInput.value.trim();

  if (!query) return; // Cannot be empty

  searchButton.disabled = true;
  weatherResult.innerHTML = "";
  alternatives.innerHTML = "";
  delete document.body.dataset.weather;
  setWeatherBackground(null);
  statusMessage.textContent = "Finding the location and checking the weather...";

  try {
    const location = await findLocation(query);
    const weather = await getWeather(location.lat, location.lon);

    displayWeather(location, weather);

    if (!assessWeather(weather).suitable) {
      await displayNearbyAlternatives(location);
      statusMessage.textContent = "Weather check complete. Choose a nearby city to compare.";
    } else {
      statusMessage.textContent = "Weather check complete.";
    }
  } catch (error) {
    console.error(error);
    statusMessage.textContent = error.message || "Something went wrong. Please try again.";
  } finally {
    searchButton.disabled = false;
  }
});

alternatives.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-city]");
  if (!button) return;

  const location = {
    name: button.dataset.city,
    country: "United Kingdom",
    lat: Number(button.dataset.latitude),
    lon: Number(button.dataset.longitude)
  };
  const distanceOrigin = {
    lat: Number(button.dataset.originLatitude),
    lon: Number(button.dataset.originLongitude)
  };
  const buttons = alternatives.querySelectorAll("button");
  buttons.forEach((cityButton) => {
    cityButton.disabled = true;
  });
  statusMessage.textContent = `Checking the weather in ${location.name}...`;

  try {
    const weather = await getWeather(location.lat, location.lon);
    displayWeather(location, weather);

    if (!assessWeather(weather).suitable) {
      await displayNearbyAlternatives(location, distanceOrigin);
      statusMessage.textContent = "Weather check complete. Choose another nearby city to compare.";
    } else {
      alternatives.innerHTML = "";
      statusMessage.textContent = "Weather check complete.";
    }
  } catch (error) {
    console.error(error);
    statusMessage.textContent = error.message || "Something went wrong. Please try again.";
    buttons.forEach((cityButton) => {
      cityButton.disabled = false;
    });
  }
});

async function findLocation(query) {
  const url = `https://api.weatherapi.com/v1/search.json?key=${API_KEY}&q=${encodeURIComponent(query)}`;
  const response = await fetch(url);

  if (!response.ok) throw new Error("The location search failed. Check your API key or try another location.");

  const matches = await response.json();
  if (!matches.length) throw new Error("No matching location was found. Try a nearby town or a full postcode.");

  const ukLocation = matches.find((match) => match.country.toLowerCase() === "united kingdom");
  if (!ukLocation) {
    throw new Error("Please enter a location in the United Kingdom.");
  }

  return {
    name: ukLocation.name,
    region: ukLocation.region,
    country: ukLocation.country,
    lat: ukLocation.lat,
    lon: ukLocation.lon
  };
}

async function getClosestCities(location) {
  if (!cityDataPromise) {
    cityDataPromise = fetch("data.csv").then(async (response) => {
      if (!response.ok) throw new Error("The coordinate CSV could not be loaded.");

      const csv = await response.text();
      const rows = csv.trim().split(/\r?\n/);
      const headers = rows[0].split(",");
      const cityIndex = headers.indexOf("city_ascii");
      const latitudeIndex = headers.indexOf("lat");
      const longitudeIndex = headers.indexOf("lng");

      if (cityIndex < 0 || latitudeIndex < 0 || longitudeIndex < 0) {
        throw new Error("The coordinate CSV does not contain the required city columns.");
      }

      return rows.slice(1).map((row) => {
        const values = row.split(",");
        return {
          name: values[cityIndex],
          lat: Number(values[latitudeIndex]),
          lon: Number(values[longitudeIndex])
        };
      }).filter((city) => city.name && Number.isFinite(city.lat) && Number.isFinite(city.lon));
    }).catch((error) => {
      cityDataPromise = undefined;
      throw error;
    });
  }

  const cities = await cityDataPromise;
  return cities
    .filter((city) => city.name.trim().toLowerCase() !== location.name.trim().toLowerCase())
    .map((city) => ({
      ...city,
      distance: getDistanceKm(location.lat, location.lon, city.lat, city.lon)
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3);
}

async function displayNearbyAlternatives(location, distanceOrigin = location) {
  alternatives.innerHTML = "<p>Finding nearby cities...</p>";
  let cities;
  try {
    cities = await getClosestCities(location);
  } catch (error) {
    alternatives.innerHTML = "";
    throw error;
  }

  cities = cities
    .map((city) => ({
      ...city,
      originDistance: getDistanceKm(distanceOrigin.lat, distanceOrigin.lon, city.lat, city.lon)
    }))
    .sort((a, b) => a.originDistance - b.originDistance);

  alternatives.innerHTML = "";
  if (!cities.length) {
    alternatives.textContent = "No nearby cities were found.";
    return;
  }

  const heading = document.createElement("h2");
  heading.textContent = "Would you like to check a nearby location?";
  const buttonGroup = document.createElement("div");
  buttonGroup.className = "city-options";

  cities.forEach((city) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.city = city.name;
    button.dataset.latitude = String(city.lat);
    button.dataset.longitude = String(city.lon);
    button.dataset.originLatitude = String(distanceOrigin.lat);
    button.dataset.originLongitude = String(distanceOrigin.lon);
    button.textContent = `${city.name} (${city.originDistance.toFixed(1)} km)`;
    buttonGroup.appendChild(button);
  });

  alternatives.append(heading, buttonGroup);
}

async function getWeather(lat, lon) {
  const coordinates = `${lat},${lon}`;
  const url = `https://api.weatherapi.com/v1/current.json?key=${API_KEY}&q=${encodeURIComponent(coordinates)}&aqi=no`;
  const response = await fetch(url);

  if (!response.ok) throw new Error("Weather data could not be retrieved.");

  const data = await response.json();
  return data.current;
}

function assessWeather(weather) {
  const reasons = [];
  const condition = weather.condition.text.toLowerCase();
  const hasBadCondition = UNSUITABLE_CONDITIONS.some((word) => condition.includes(word));

  if (weather.temp_c < LIMITS.minTemperature) reasons.push("It is quite cold, consider taking a warm coat.");
  if (weather.temp_c > LIMITS.maxTemperature) reasons.push("It is hot, bring water as dogs may overheat.");
  if (weather.wind_kph > LIMITS.maxWind) reasons.push("Wind speeds are high, small dogs may fly away.");
  if (weather.precip_mm > LIMITS.maxRain) reasons.push("There is noticeable precipitation. Consider an umbrella or hood.");
  if (hasBadCondition) reasons.push(`The current condition is ${weather.condition.text.toLowerCase()}.`);

  return {
    suitable: reasons.length === 0,
    reasons
  };
}

function displayWeather(location, weather) {
  const weatherTheme = getWeatherTheme(weather);
  document.body.dataset.weather = weatherTheme;
  setWeatherBackground(weatherTheme);

  const assessment = assessWeather(weather);
  const resultClass = assessment.suitable ? "good" : "bad";
  const heading = assessment.suitable ? "Looks suitable for a walk" : "Not ideal for a dog walk";
  const reasonsHtml = assessment.reasons.length
    ? `<ul>${assessment.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>`
    : "<p>No major weather concerns were detected using the current settings.</p>";

  weatherResult.innerHTML = `
    <div class="result">
      <h2>${escapeHtml(location.name)}, ${escapeHtml(location.country)}</h2>
      <h3 class="${resultClass}">${heading}</h3>
      <p><strong>${Math.round(weather.temp_c)}°C</strong> · ${escapeHtml(weather.condition.text)}</p>
      <p>Wind: ${Math.round(weather.wind_kph)} km/h | Precipitation: ${weather.precip_mm} mm</p>
      ${reasonsHtml}
    </div>
  `;
}

function setWeatherBackground(theme) {
  const source = WEATHER_BACKGROUND_VIDEOS[theme];
  if (!source) {
    clearWeatherBackgroundVideo();
    return;
  }

  if (weatherBackground.getAttribute("src") !== source) {
    weatherBackground.src = source;
  }
}

function clearWeatherBackgroundVideo() {
  if (weatherBackground.hasAttribute("src")) {
    weatherBackground.pause();
    weatherBackground.removeAttribute("src");
    weatherBackground.load();
  }
}

function getWeatherTheme(weather) {
  const condition = weather.condition.text.toLowerCase();

  if (condition.includes("thunder")) return "storm";
  if (["ice", "icy", "frost", "freezing"].some((word) => condition.includes(word))) {
    return "icy";
  }
  if (["snow", "sleet", "blizzard", "ice pellets"].some((word) => condition.includes(word))) {
    return "snow";
  }
  if (condition.includes("rain") || condition.includes("drizzle")) return "rain";
  if (condition.includes("fog") || condition.includes("mist")) return "fog";
  if (weather.temp_c > LIMITS.maxTemperature) return "hot";
  if (weather.temp_c < LIMITS.minTemperature) return "cold";
  if (weather.is_day === 0 && (condition.includes("clear") || condition.includes("sunny"))) {
    return "night";
  }
  if (condition.includes("cloud") || condition.includes("overcast")) return "cloudy";
  if (condition.includes("clear") || condition.includes("sunny")) return "sunny";

  return "cloudy";
}

// async function getNearbyPlaces(location) {
//   const radiusMetres = 30000;
  
//   const query = `[out:json][timeout:20];(node(around:${radiusMetres},${location.lat},${location.lon})[place~"^(city|town|village)$"];way(around:${radiusMetres},${location.lat},${location.lon})[place~"^(city|town|village)$"];relation(around:${radiusMetres},${location.lat},${location.lon})[place~"^(city|town|village)$"];);out center tags;`;
//   const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
//   const response = await fetch(url);

//   if (!response.ok) throw new Error("Nearby locations could not be found right now.");

//   const data = await response.json();
//   const uniquePlaces = new Map();

//   for (const item of data.elements) {
//     const name = item.tags?.name;
//     const lat = item.lat ?? item.center?.lat;
//     const lon = item.lon ?? item.center?.lon;

//     if (!name || lat === undefined || lon === undefined) continue;
//     if (name.toLowerCase() === location.name.toLowerCase()) continue;

//     const distance = getDistanceKm(location.lat, location.lon, lat, lon);
//     if (distance < 3 || distance > 30) continue;

//     if (!uniquePlaces.has(name)) {
//       uniquePlaces.set(name, { name, lat, lon, distance });
//     }
//   }

//   return [...uniquePlaces.values()].sort((a, b) => a.distance - b.distance).slice(0, 8);
// }

function getDistanceKm(lat1, lon1, lat2, lon2) {
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const earthRadiusKm = 6371;
  const latitudeDifference = toRadians(lat2 - lat1);
  const longitudeDifference = toRadians(lon2 - lon1);
  const value = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2))
    * Math.sin(longitudeDifference / 2) ** 2;

  return 2 * earthRadiusKm * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

async function findNearbyAlternatives(location) {
  alternatives.innerHTML = "";

  // try {
  //   const places = await getNearbyPlaces(location);
  //   if (!places.length) {
  //     alternatives.textContent = "No nearby towns or cities were found within 30 km.";
  //     return;
  //   }

  //   const checks = await Promise.allSettled(
  //     places.map(async (place) => ({
  //       place,
  //       weather: await getWeather(place.lat, place.lon)
  //     }))
  //   );

  //   const suitablePlaces = checks
  //     .filter((check) => check.status === "fulfilled")
  //     .map((check) => check.value)
  //     .filter((item) => assessWeather(item.weather).suitable)
  //     .sort((a, b) => a.place.distance - b.place.distance);

  //   if (!suitablePlaces.length) {
  //     alternatives.innerHTML = "<p>No nearby locations passed the current weather checks. You may want to try again later.</p>";
  //     return;
  //   }

  //   alternatives.innerHTML = `<h2>Nearby places with better walking weather</h2>`;

  //   for (const item of suitablePlaces) {
  //     const card = document.createElement("div");
  //     card.className = "alternative";
  //     card.innerHTML = `
  //       <h3>${escapeHtml(item.place.name)}</h3>
  //       <p>${Math.round(item.weather.temp_c)}°C · ${escapeHtml(item.weather.condition.text)}</p>
  //       <p>Wind: ${Math.round(item.weather.wind_kph)} km/h · ${item.place.distance.toFixed(1)} km away</p>
  //       <p class="good">Looks suitable using the current settings.</p>
  //     `;
  //     alternatives.appendChild(card);
  //   }

  //   statusMessage.textContent = "Weather check complete. Nearby alternatives are shown below.";
  // } catch (error) {
  //   console.error(error);
  //   alternatives.textContent = "The nearby-location search is temporarily unavailable. You can still use the weather result above.";
  // }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}