(function () {
  const config = window.CARGO_BOOST_CONFIG || {};
  const state = {
    data: null,
    source: null,
    loadedAt: null,
    warning: null,
    selectedMode: null,
    lastCalc: null,
    services: {
      pickup: false,
      delivery: false,
      package: false,
      documents: false,
      insurance: false,
    },
  };

  const els = {
    status: document.getElementById("dataStatus"),
    alertBox: document.getElementById("alertBox"),
    oversizeNote: document.getElementById("oversizeNote"),
    oversizeDetails: document.getElementById("oversizeDetails"),
    refreshBtn: document.getElementById("refreshBtn"),
    form: document.getElementById("calcForm"),
    cityFrom: document.getElementById("cityFrom"),
    cityTo: document.getElementById("cityTo"),
    swapBtn: document.getElementById("swapBtn"),
    weight: document.getElementById("weight"),
    places: document.getElementById("places"),
    volume: document.getElementById("volume"),
    length: document.getElementById("length"),
    width: document.getElementById("width"),
    height: document.getElementById("height"),
    oversized: document.getElementById("oversized"),
    tempMode: document.getElementById("tempMode"),
    tempModeWrap: document.getElementById("tempModeWrap"),
    hardPack: document.getElementById("hardPack"),
    cargoCost: document.getElementById("cargoCost"),
    formError: document.getElementById("formError"),
    resultBlock: document.getElementById("resultBlock"),
    modeCards: document.getElementById("modeCards"),
    servicesBox: document.getElementById("servicesBox"),
    totalPrice: document.getElementById("totalPrice"),
    totalHint: document.getElementById("totalHint"),
    explainList: document.getElementById("explainList"),
    openRequestBtn: document.getElementById("openRequestBtn"),
    requestForm: document.getElementById("requestForm"),
    requestPreview: document.getElementById("requestPreview"),
    requestError: document.getElementById("requestError"),
    requestSuccess: document.getElementById("requestSuccess"),
    reqName: document.getElementById("reqName"),
    reqPhone: document.getElementById("reqPhone"),
    reqEmail: document.getElementById("reqEmail"),
    reqComment: document.getElementById("reqComment"),
    cabinetBtn: document.getElementById("cabinetBtn"),
    callbackBtn: document.getElementById("callbackBtn"),
    cabinetModal: document.getElementById("cabinetModal"),
    callbackModal: document.getElementById("callbackModal"),
    cabinetForm: document.getElementById("cabinetForm"),
    callbackForm: document.getElementById("callbackForm"),
    cabinetEmail: document.getElementById("cabinetEmail"),
    cabinetPassword: document.getElementById("cabinetPassword"),
    cabinetError: document.getElementById("cabinetError"),
    callbackName: document.getElementById("callbackName"),
    callbackPhone: document.getElementById("callbackPhone"),
    callbackError: document.getElementById("callbackError"),
    callbackSuccess: document.getElementById("callbackSuccess"),
  };

  function openModal(modal) {
    modal.classList.remove("hidden");
  }

  function closeModal(modal) {
    modal.classList.add("hidden");
  }

  function closeAllModals() {
    closeModal(els.cabinetModal);
    closeModal(els.callbackModal);
  }

  function money(value) {
    return Math.round(Number(value) || 0).toLocaleString("ru-RU") + " ₽";
  }

  function num(value) {
    if (value === "" || value == null) return null;
    const n = Number(String(value).replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }

  function showAlert(text, isError) {
    if (!text) {
      els.alertBox.classList.add("hidden");
      els.alertBox.textContent = "";
      return;
    }
    els.alertBox.textContent = text;
    els.alertBox.classList.remove("hidden");
    els.alertBox.style.background = isError ? "#fde8e6" : "#fff4d6";
    els.alertBox.style.color = isError ? "#b42318" : "#7a4d00";
  }

  function formatTime(iso) {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function updateStatus() {
    els.status.textContent = formatTime(state.loadedAt);
  }

  function updateOversizeNote() {
    if (!state.data) return;
    const weightFrom = state.data.weightRules[0] && state.data.weightRules[0].from;
    const sizeFrom = String(state.data.sizeRules[0] && state.data.sizeRules[0].from).replace(".", ",");
    const text =
      "* Негабарит — грузовое место, которое тяжелее " + weightFrom +
      " кг или у которого сумма длины, ширины и высоты от " + sizeFrom +
      " м. Такой груз сложнее грузить и размещать, поэтому к перевозке добавляется наценка.";
    if (els.oversizeNote) els.oversizeNote.textContent = text;
    if (els.oversizeDetails) {
      els.oversizeDetails.textContent =
        "Негабаритным считается место от " + weightFrom +
        " кг или с суммой трёх измерений от " + sizeFrom +
        " м. Если сработали оба правила, берётся большая наценка.";
    }
  }

  function fillCities() {
    const cities = (state.data && state.data.cities) || [];
    const options = ['<option value="">Выберите город</option>']
      .concat(cities.map((city) => `<option value="${city.id}">${city.name}</option>`))
      .join("");
    const from = els.cityFrom.value;
    const to = els.cityTo.value;
    els.cityFrom.innerHTML = options;
    els.cityTo.innerHTML = options;
    if (from) els.cityFrom.value = from;
    if (to) els.cityTo.value = to;
  }

  function cityById(id) {
    return (state.data.cities || []).find((city) => city.id === id);
  }

  function updateTempAvailability() {
    if (!state.data || !els.tempModeWrap) return;
    const fromCity = cityById(els.cityFrom.value);
    const toCity = cityById(els.cityTo.value);
    const available = !fromCity || !toCity || (fromCity.tempMode && toCity.tempMode);
    els.tempModeWrap.classList.toggle("hidden", !available);
    if (!available) els.tempMode.checked = false;
  }

  function gridCoef(grid, value) {
    let coef = 1;
    (grid || []).forEach((item) => {
      if (value >= item.from) coef = item.coef;
    });
    return coef;
  }

  function rulePct(rules, value) {
    let pct = 0;
    (rules || []).forEach((rule) => {
      if (value >= rule.from) pct = rule.pct;
    });
    return pct;
  }

  function readCargo() {
    const placesRaw = num(els.places.value);
    const places = placesRaw == null ? 1 : Math.round(placesRaw);
    const weight = num(els.weight.value);
    const length = num(els.length.value);
    const width = num(els.width.value);
    const height = num(els.height.value);
    const hasDims = length > 0 && width > 0 && height > 0;
    let volume = num(els.volume.value);
    if (hasDims && places >= 1) {
      volume = Number((length * width * height * places).toFixed(3));
      els.volume.value = String(volume);
    }
    const placeWeight = weight && places ? weight / places : 0;
    const dimSum = hasDims ? length + width + height : 0;
    const autoOversize =
      (state.data.weightRules[0] && placeWeight >= state.data.weightRules[0].from) ||
      (state.data.sizeRules[0] && dimSum >= state.data.sizeRules[0].from);
    if (autoOversize) els.oversized.checked = true;
    return {
      fromId: els.cityFrom.value,
      toId: els.cityTo.value,
      weight,
      places,
      volume,
      length,
      width,
      height,
      hasDims,
      placeWeight,
      dimSum,
      oversized: els.oversized.checked || autoOversize,
      tempMode: els.tempMode.checked,
      hardPack: els.hardPack.checked,
      cargoCost: num(els.cargoCost.value) || 0,
    };
  }

  function validate(cargo) {
    if (!state.data) return "Тарифы ещё не загружены.";
    if (!cargo.fromId || !cargo.toId) return "Выберите город отправления и город доставки.";
    if (cargo.fromId === cargo.toId) return "Города отправления и доставки должны отличаться.";
    if (!(cargo.weight > 0)) return "Укажите вес больше нуля.";
    if (!(cargo.places >= 1)) return "Количество мест должно быть не меньше 1.";
    if (num(els.places.value) == null) return "Укажите количество мест.";
    if (!(cargo.volume > 0)) return "Укажите объём больше нуля или заполните габариты.";
    return "";
  }

  function servicePrice(code, cargo, fromCity, toCity) {
    const pack = state.data.services.package || { value: 0, min: 0 };
    const docs = state.data.services.documents || { value: 0 };
    const insurance = state.data.services.insurance || { value: 0, min: 0 };
    if (code === "pickup") return fromCity && fromCity.pickup ? fromCity.pickupPrice : 0;
    if (code === "delivery") return toCity && toCity.delivery ? toCity.deliveryPrice : 0;
    if (code === "package") return Math.max(cargo.volume * pack.value, pack.min || 0);
    if (code === "documents") return docs.value || 0;
    if (code === "insurance") {
      if (!(cargo.cargoCost > 0)) return 0;
      return Math.max(cargo.cargoCost * (insurance.value / 100), insurance.min || 0);
    }
    return 0;
  }

  function calculate(cargo) {
    const fromCity = cityById(cargo.fromId);
    const toCity = cityById(cargo.toId);
    const tempCoef = state.data.tempCoef || 1;
    const hardCoef = (state.data.services.hard_pack && state.data.services.hard_pack.value) || 1;
    const discountPct = (state.data.services.online_discount && state.data.services.online_discount.value) || 0;
    const weightPct = rulePct(state.data.weightRules, cargo.placeWeight);
    const sizePct = rulePct(state.data.sizeRules, cargo.dimSum);
    let overPct = Math.max(weightPct, sizePct);
    if (cargo.oversized && overPct === 0) {
      overPct = (state.data.weightRules[0] && state.data.weightRules[0].pct) || 0;
    }

    const billedVolume = cargo.hardPack ? cargo.volume * hardCoef : cargo.volume;
    const weightCoef = gridCoef(state.data.weightGrid, cargo.weight);
    const volumeCoef = gridCoef(state.data.volumeGrid, billedVolume);

    const variants = [];
    (state.data.tariffs || []).forEach((tariff) => {
      if (tariff.fromId !== cargo.fromId || tariff.toId !== cargo.toId) return;
      if (cargo.tempMode && (!fromCity.tempMode || !toCity.tempMode)) return;
      let rateKg = tariff.rateKg;
      let rateM3 = tariff.rateM3;
      let minPrice = tariff.minPrice;
      if (cargo.tempMode) {
        rateKg *= tempCoef;
        rateM3 *= tempCoef;
        minPrice *= tempCoef;
      }
      const weightCost = cargo.weight * rateKg * weightCoef;
      const volumeCost = billedVolume * rateM3 * volumeCoef;
      const base = Math.max(weightCost, volumeCost, minPrice);
      const withOver = base * (1 + overPct / 100);
      const discount = withOver * (discountPct / 100);
      const transport = withOver - discount;
      variants.push({
        mode: tariff.mode,
        modeName: tariff.modeName,
        days: tariff.days,
        tempMode: cargo.tempMode,
        rateKg,
        rateM3,
        minPrice,
        weightCost,
        volumeCost,
        base,
        overPct,
        withOver,
        discount,
        discountPct,
        transport,
      });
    });

    variants.sort((a, b) => a.transport - b.transport);
    return {
      cargo,
      fromCity,
      toCity,
      billedVolume,
      weightCoef,
      volumeCoef,
      overPct,
      variants,
    };
  }

  function currentVariant() {
    if (!state.lastCalc) return null;
    return state.lastCalc.variants.find((item) => item.mode === state.selectedMode) || state.lastCalc.variants[0];
  }

  function extrasTotal(calc, variant) {
    if (!calc || !variant) return 0;
    let sum = 0;
    Object.keys(state.services).forEach((code) => {
      if (state.services[code]) sum += servicePrice(code, calc.cargo, calc.fromCity, calc.toCity);
    });
    return sum;
  }

  function renderServices(calc) {
    const fromCity = calc.fromCity;
    const toCity = calc.toCity;
    const items = [
      { code: "pickup", name: "Забрать груз от двери отправителя", available: fromCity.pickup },
      { code: "delivery", name: "Доставить груз до двери получателя", available: toCity.delivery },
      { code: "package", name: "Изготовление упаковки", available: true },
      { code: "documents", name: "Возврат документов", available: true },
      { code: "insurance", name: "Застраховать груз по заявленной стоимости", available: true },
    ].filter((item) => item.available);

    els.servicesBox.innerHTML = items.map((item) => {
      const price = servicePrice(item.code, calc.cargo, fromCity, toCity);
      const disabled = item.code === "insurance" && !(calc.cargo.cargoCost > 0);
      if (disabled) state.services.insurance = false;
      return `
        <label class="service">
          <input type="checkbox" data-service="${item.code}" ${state.services[item.code] ? "checked" : ""} ${disabled ? "disabled" : ""}>
          <span>${item.name}${disabled ? " — укажите стоимость груза" : ""}</span>
          <strong>${money(price)}</strong>
        </label>
      `;
    }).join("");
  }

  function renderResult() {
    const calc = state.lastCalc;
    if (!calc || !calc.variants.length) {
      els.resultBlock.classList.add("hidden");
      return;
    }
    if (!calc.variants.some((item) => item.mode === state.selectedMode)) {
      state.selectedMode = calc.variants[0].mode;
    }
    const variant = currentVariant();
    els.modeCards.innerHTML = calc.variants.map((item) => `
      <button type="button" class="card ${item.mode === variant.mode ? "is-active" : ""}" data-mode="${item.mode}">
        <div>${item.modeName}</div>
        <small>температурный режим: ${item.tempMode ? "Да" : "Нет"}</small>
        <strong>${money(item.transport)}</strong>
        <small>срок: ${item.days} дн.</small>
        <small>онлайн-скидка: ${money(item.discount)}</small>
      </button>
    `).join("");

    renderServices(calc);
    const extras = extrasTotal(calc, variant);
    const total = variant.transport + extras;
    els.totalPrice.textContent = money(total);
    els.totalHint.textContent =
      calc.fromCity.name + " → " + calc.toCity.name +
      " · " + variant.modeName +
      " · перевозка " + money(variant.transport) +
      " · услуги " + money(extras);

    els.explainList.innerHTML = [
      "Вес места: " + calc.cargo.placeWeight.toFixed(1) + " кг",
      "Объём к расчёту: " + calc.billedVolume.toFixed(3) + " м³",
      "Коэффициент веса: " + calc.weightCoef,
      "Коэффициент объёма: " + calc.volumeCoef,
      "Стоимость по весу: " + money(variant.weightCost),
      "Стоимость по объёму: " + money(variant.volumeCost),
      "Минимум направления: " + money(variant.minPrice),
      "База перевозки: " + money(variant.base),
      "Наценка за негабарит: " + variant.overPct + "%",
      "Онлайн-скидка: " + money(variant.discount),
      "Итог: " + money(total),
    ].map((line) => "<li>" + line + "</li>").join("");

    els.resultBlock.classList.remove("hidden");
    updateRequestPreview();
  }

  function runCalc() {
    const cargo = readCargo();
    const error = validate(cargo);
    if (error) {
      els.formError.textContent = error;
      els.formError.classList.remove("hidden");
      return false;
    }
    if (cargo.tempMode) {
      const fromCity = cityById(cargo.fromId);
      const toCity = cityById(cargo.toId);
      if (!fromCity.tempMode || !toCity.tempMode) {
        els.formError.textContent = "Для выбранных городов температурный режим недоступен.";
        els.formError.classList.remove("hidden");
        return false;
      }
    }
    els.formError.classList.add("hidden");
    state.lastCalc = calculate(cargo);
    if (!state.lastCalc.variants.length) {
      els.formError.textContent = "Для этого направления нет доступных режимов перевозки.";
      els.formError.classList.remove("hidden");
      els.resultBlock.classList.add("hidden");
      return false;
    }
    renderResult();
    return true;
  }

  function updateRequestPreview() {
    const calc = state.lastCalc;
    const variant = currentVariant();
    if (!calc || !variant) {
      els.requestPreview.textContent = "Сначала рассчитайте стоимость.";
      return;
    }
    const extras = extrasTotal(calc, variant);
    const chosen = Object.keys(state.services)
      .filter((code) => state.services[code])
      .map((code) => ({
        pickup: "забор от двери",
        delivery: "доставка до двери",
        package: "упаковка",
        documents: "возврат документов",
        insurance: "страхование",
      }[code]));
    els.requestPreview.textContent = [
      calc.fromCity.name + " → " + calc.toCity.name,
      "Груз: " + calc.cargo.weight + " кг, " + calc.cargo.volume + " м³, мест: " + calc.cargo.places,
      "Режим: " + variant.modeName + ", срок " + variant.days + " дн.",
      "Услуги: " + (chosen.length ? chosen.join(", ") : "нет"),
      "Итого: " + money(variant.transport + extras),
    ].join("\n");
  }

  async function loadWorkbook(manual) {
    els.refreshBtn.disabled = true;
    try {
      const fileName = config.LOCAL_XLSX || "cargo_database.xlsx";
      const response = await fetch(fileName + "?t=" + Date.now(), { cache: "no-store" });
      if (!response.ok) throw new Error("Не удалось загрузить тарифы");
      const buffer = await response.arrayBuffer();
      if (!window.CARGO_BOOST_WORKBOOK) throw new Error("Не удалось открыть таблицу тарифов");
      state.data = window.CARGO_BOOST_WORKBOOK.parse(buffer);
      state.source = "file";
      state.loadedAt = new Date().toISOString();
      state.warning = null;
      fillCities();
      updateTempAvailability();
      updateOversizeNote();
      updateStatus();
      if (state.warning) showAlert("Не удалось загрузить свежие данные. Оставлены последние доступные тарифы.", true);
      else showAlert("");
      if (state.lastCalc) runCalc();
    } catch (error) {
      showAlert("Не удалось загрузить свежие данные. Если расчёт уже был, оставлены последние загруженные тарифы.", true);
      if (!state.data) els.status.textContent = "—";
    } finally {
      els.refreshBtn.disabled = false;
    }
  }

  function bind() {
    ["length", "width", "height", "places"].forEach((id) => {
      document.getElementById(id).addEventListener("input", () => {
        const length = num(els.length.value);
        const width = num(els.width.value);
        const height = num(els.height.value);
        const places = Math.max(1, Math.round(num(els.places.value) || 1));
        if (length > 0 && width > 0 && height > 0) {
          els.volume.value = String(Number((length * width * height * places).toFixed(3)));
        }
      });
    });

    els.swapBtn.addEventListener("click", () => {
      const current = els.cityFrom.value;
      els.cityFrom.value = els.cityTo.value;
      els.cityTo.value = current;
      updateTempAvailability();
    });

    els.cityFrom.addEventListener("change", updateTempAvailability);
    els.cityTo.addEventListener("change", updateTempAvailability);
    els.cargoCost.addEventListener("input", () => {
      if (state.lastCalc) runCalc();
    });

    els.form.addEventListener("submit", (event) => {
      event.preventDefault();
      runCalc();
    });

    els.modeCards.addEventListener("click", (event) => {
      const card = event.target.closest("[data-mode]");
      if (!card) return;
      state.selectedMode = card.getAttribute("data-mode");
      renderResult();
    });

    els.servicesBox.addEventListener("change", (event) => {
      const input = event.target.closest("[data-service]");
      if (!input) return;
      state.services[input.getAttribute("data-service")] = input.checked;
      renderResult();
    });

    els.refreshBtn.addEventListener("click", () => loadWorkbook(true));
    els.openRequestBtn.addEventListener("click", () => {
      els.requestForm.classList.remove("hidden");
      updateRequestPreview();
    });

    els.requestForm.addEventListener("submit", (event) => {
      event.preventDefault();
      els.requestError.classList.add("hidden");
      els.requestSuccess.classList.add("hidden");
      if (!state.lastCalc) {
        els.requestError.textContent = "Сначала рассчитайте стоимость.";
        els.requestError.classList.remove("hidden");
        return;
      }
      const name = els.reqName.value.trim();
      const phone = els.reqPhone.value.trim();
      const email = els.reqEmail.value.trim();
      if (!name || !phone || !email) {
        els.requestError.textContent = "Заполните имя, телефон и email.";
        els.requestError.classList.remove("hidden");
        return;
      }
      const variant = currentVariant();
      const extras = extrasTotal(state.lastCalc, variant);
      const request = {
        createdAt: new Date().toISOString(),
        name,
        phone,
        email,
        comment: els.reqComment.value.trim(),
        from: state.lastCalc.fromCity.name,
        to: state.lastCalc.toCity.name,
        cargo: state.lastCalc.cargo,
        mode: variant.modeName,
        days: variant.days,
        services: { ...state.services },
        total: Math.round(variant.transport + extras),
      };
      const saved = JSON.parse(localStorage.getItem("cargoBoostRequests") || "[]");
      saved.push(request);
      localStorage.setItem("cargoBoostRequests", JSON.stringify(saved));
      els.requestSuccess.textContent = "Заявка сохранена. Мы получили расчёт и свяжемся с вами. Номер заявки: CB-" + saved.length;
      els.requestSuccess.classList.remove("hidden");
      els.requestForm.reset();
    });

    els.cabinetBtn.addEventListener("click", () => {
      els.cabinetError.classList.add("hidden");
      openModal(els.cabinetModal);
      els.cabinetEmail.focus();
    });
    els.callbackBtn.addEventListener("click", () => {
      els.callbackError.classList.add("hidden");
      els.callbackSuccess.classList.add("hidden");
      openModal(els.callbackModal);
      els.callbackName.focus();
    });
    document.querySelectorAll("[data-close-modal]").forEach((button) => {
      button.addEventListener("click", closeAllModals);
    });
    [els.cabinetModal, els.callbackModal].forEach((modal) => {
      modal.addEventListener("click", (event) => {
        if (event.target === modal) closeAllModals();
      });
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeAllModals();
    });

    els.cabinetForm.addEventListener("submit", (event) => {
      event.preventDefault();
      els.cabinetError.classList.add("hidden");
      const email = els.cabinetEmail.value.trim();
      const password = els.cabinetPassword.value.trim();
      if (!email || !password) {
        els.cabinetError.textContent = "Введите email и пароль.";
        els.cabinetError.classList.remove("hidden");
        return;
      }
      els.cabinetError.textContent = "Вход в кабинет пока недоступен.";
      els.cabinetError.classList.remove("hidden");
    });

    els.callbackForm.addEventListener("submit", (event) => {
      event.preventDefault();
      els.callbackError.classList.add("hidden");
      els.callbackSuccess.classList.add("hidden");
      const name = els.callbackName.value.trim();
      const phone = els.callbackPhone.value.trim();
      if (!name || !phone) {
        els.callbackError.textContent = "Заполните имя и телефон.";
        els.callbackError.classList.remove("hidden");
        return;
      }
      const saved = JSON.parse(localStorage.getItem("cargoBoostCallbacks") || "[]");
      saved.push({ createdAt: new Date().toISOString(), name, phone });
      localStorage.setItem("cargoBoostCallbacks", JSON.stringify(saved));
      els.callbackSuccess.textContent = "Заявка принята. Мы перезвоним вам в ближайшее время.";
      els.callbackSuccess.classList.remove("hidden");
      els.callbackForm.reset();
    });
  }

  bind();
  loadWorkbook(false);
  setInterval(() => loadWorkbook(false), config.REFRESH_MS || 60000);
})();
