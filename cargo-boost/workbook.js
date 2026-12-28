(function (global) {
  function yes(value) {
    return ["да", "yes", "true", "1"].indexOf(String(value || "").trim().toLowerCase()) !== -1;
  }

  function num(value, fallback) {
    if (value === null || value === undefined || value === "") return fallback;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    const parsed = Number(String(value).trim().replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function cell(row, index, fallback) {
    if (!row || index >= row.length || row[index] === undefined) return fallback;
    return row[index];
  }

  function text(value) {
    return String(value == null ? "" : value).trim();
  }

  function sheetRows(workbook, name) {
    const sheet = workbook.Sheets[name];
    if (!sheet) throw new Error("В файле нет листа «" + name + "»");
    return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null });
  }

  function findHeaderRow(rows, firstHeader) {
    for (let i = 0; i < rows.length; i += 1) {
      if (rows[i] && text(rows[i][0]) === firstHeader) return i;
    }
    throw new Error("Не найдена шапка таблицы: " + firstHeader);
  }

  function parse(buffer) {
    if (!global.XLSX) throw new Error("Не удалось открыть таблицу тарифов");
    const workbook = XLSX.read(buffer, { type: "array", cellDates: false });

    const cityRows = sheetRows(workbook, "Города");
    const cityHeader = findHeaderRow(cityRows, "ID");
    const cities = [];
    for (let i = cityHeader + 1; i < cityRows.length; i += 1) {
      const row = cityRows[i];
      if (!cell(row, 0)) continue;
      cities.push({
        id: text(cell(row, 0)),
        name: text(cell(row, 1)),
        region: text(cell(row, 2)),
        terminal: yes(cell(row, 3)),
        pickup: yes(cell(row, 4)),
        delivery: yes(cell(row, 5)),
        pickupPrice: num(cell(row, 6), 0) || 0,
        deliveryPrice: num(cell(row, 7), 0) || 0,
        tempMode: yes(cell(row, 8)),
      });
    }

    const modeRows = sheetRows(workbook, "Режимы");
    const modeHeader = findHeaderRow(modeRows, "Код");
    const modes = [];
    let trainMinKm = 450;
    let trainFastMinKm = 600;
    let tempCoef = 1.27;
    for (let i = modeHeader + 1; i < modeRows.length; i += 1) {
      const row = modeRows[i];
      const code = text(cell(row, 0));
      if (code === "auto" || code === "train" || code === "train_fast") {
        modes.push({
          code: code,
          name: text(cell(row, 1)),
          tempCoef: num(cell(row, 5), 1.27) || 1.27,
        });
        if (cell(row, 5) != null) tempCoef = num(cell(row, 5), tempCoef) || tempCoef;
      }
      const label = text(cell(row, 0));
      if (label.indexOf("Порог ЖД скоростной") === 0) {
        trainFastMinKm = num(cell(row, 1), trainFastMinKm) || trainFastMinKm;
      } else if (label.indexOf("Порог ЖД") === 0) {
        trainMinKm = num(cell(row, 1), trainMinKm) || trainMinKm;
      }
    }

    const tariffRows = sheetRows(workbook, "Тарифы");
    const tariffHeader = findHeaderRow(tariffRows, "ID");
    const tariffs = [];
    for (let i = tariffHeader + 1; i < tariffRows.length; i += 1) {
      const row = tariffRows[i];
      if (!cell(row, 0)) continue;
      tariffs.push({
        id: text(cell(row, 0)),
        fromId: text(cell(row, 1)),
        fromName: text(cell(row, 2)),
        toId: text(cell(row, 3)),
        toName: text(cell(row, 4)),
        distanceKm: num(cell(row, 5), 0) || 0,
        mode: text(cell(row, 6)),
        modeName: text(cell(row, 7)),
        days: Math.round(num(cell(row, 8), 0) || 0),
        minPrice: num(cell(row, 9), 0) || 0,
        rateKg: num(cell(row, 10), 0) || 0,
        rateM3: num(cell(row, 11), 0) || 0,
      });
    }

    const gridRows = sheetRows(workbook, "Сетки_скидок");
    const weightHeader = findHeaderRow(gridRows, "Вес от, кг");
    const weightGrid = [];
    for (let i = weightHeader + 1; i < gridRows.length; i += 1) {
      const row = gridRows[i];
      if (num(cell(row, 0)) == null || text(cell(row, 0)).indexOf("Сетка") === 0) {
        if (weightGrid.length) break;
        continue;
      }
      if (num(cell(row, 2)) == null) break;
      weightGrid.push({
        from: num(cell(row, 0), 0) || 0,
        to: num(cell(row, 1), 0) || 0,
        coef: num(cell(row, 2), 1) || 1,
      });
    }

    const volumeHeader = findHeaderRow(gridRows, "Объём от, м³");
    const volumeGrid = [];
    for (let i = volumeHeader + 1; i < gridRows.length; i += 1) {
      const row = gridRows[i];
      if (num(cell(row, 0)) == null) break;
      volumeGrid.push({
        from: num(cell(row, 0), 0) || 0,
        to: num(cell(row, 1), 0) || 0,
        coef: num(cell(row, 2), 1) || 1,
      });
    }

    const overRows = sheetRows(workbook, "Правила_негабарита");
    const weightRuleHeader = findHeaderRow(overRows, "Вес места от, кг");
    const weightRules = [];
    for (let i = weightRuleHeader + 1; i < overRows.length; i += 1) {
      const row = overRows[i];
      if (num(cell(row, 0)) == null) break;
      weightRules.push({ from: num(cell(row, 0), 0) || 0, pct: num(cell(row, 1), 0) || 0 });
    }

    const sizeRuleHeader = findHeaderRow(overRows, "Сумма сторон от, м");
    const sizeRules = [];
    for (let i = sizeRuleHeader + 1; i < overRows.length; i += 1) {
      const row = overRows[i];
      if (num(cell(row, 0)) == null) break;
      sizeRules.push({ from: num(cell(row, 0), 0) || 0, pct: num(cell(row, 1), 0) || 0 });
    }

    const serviceRows = sheetRows(workbook, "Цены_услуг");
    const serviceHeader = findHeaderRow(serviceRows, "Код");
    const services = {};
    for (let i = serviceHeader + 1; i < serviceRows.length; i += 1) {
      const row = serviceRows[i];
      const code = text(cell(row, 0));
      if (!code || code.indexOf("Где") === 0) break;
      let value = cell(row, 3);
      if (typeof value === "string" && value.charAt(0) === "=") value = tempCoef;
      services[code] = {
        code: code,
        name: text(cell(row, 1)),
        unit: text(cell(row, 2)),
        value: num(value, 0) || 0,
        min: num(cell(row, 4), 0) || 0,
        rule: text(cell(row, 5)),
      };
    }

    const howRows = sheetRows(workbook, "Как_считать");
    const howHeader = findHeaderRow(howRows, "Шаг");
    const howTo = [];
    for (let i = howHeader + 1; i < howRows.length; i += 1) {
      const row = howRows[i];
      if (!cell(row, 0)) break;
      howTo.push({ step: text(cell(row, 0)), rule: text(cell(row, 1)) });
    }

    if (!cities.length || !tariffs.length) {
      throw new Error("В файле нет городов или тарифов");
    }

    return {
      cities: cities,
      modes: modes,
      tariffs: tariffs,
      weightGrid: weightGrid,
      volumeGrid: volumeGrid,
      weightRules: weightRules,
      sizeRules: sizeRules,
      services: services,
      howTo: howTo,
      trainMinKm: trainMinKm,
      trainFastMinKm: trainFastMinKm,
      tempCoef: (services.temp_mode && services.temp_mode.value) || tempCoef,
    };
  }

  global.CARGO_BOOST_WORKBOOK = { parse: parse };
})(window);
