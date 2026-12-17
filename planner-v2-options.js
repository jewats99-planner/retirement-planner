window.addEventListener('DOMContentLoaded', () => {
  const fields = [...document.querySelectorAll('.input-row input, .input-row select, #runSimCount')];
  const key = 'retirement-planner.v2.inputs';
  const ready = $('simStatus').textContent;
  let pending, latest, baseline;

  $('aboutButton').onclick = () => {
    const content = $('aboutText');
    content.hidden = !content.hidden;
    $('aboutButton').setAttribute('aria-expanded', String(!content.hidden));
  };

  for (const field of fields) {
    const label = field.parentNode.querySelector('label');
    label.htmlFor = field.id;
    const tip = field.parentNode.querySelector('.tip');
    if (!tip) continue;
    tip.tabIndex = 0;
    tip.setAttribute('role', 'button');
    tip.setAttribute('aria-label', label.textContent + '. ' + tip.dataset.tip);
    tip.onclick = () => {
      tip.focus();
      tip.classList.toggle('shown');
    };
    tip.onblur = () => tip.classList.remove('shown');
    tip.onkeydown = e => {
      if (e.key === 'Escape') tip.blur();
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tip.click();
      }
    };
  }

  function read(defaults = false) {
    return Object.fromEntries(fields.map(f => {
      let value = defaults ? f.defaultValue : f.value;
      if (f.type === 'checkbox') value = defaults ? f.defaultChecked : f.checked;
      if (defaults && f.options) value = ([...f.options].find(o => o.defaultSelected) || f.options[0]).value;
      return [f.id, value];
    }));
  }

  function apply(values) {
    for (const f of fields) {
      if (f.type === 'checkbox') f.checked = values[f.id];
      else f.value = values[f.id];
    }
    $('transferStatus').hidden = true;
    checkResults();
  }

  function changed(a, b) {
    return fields.filter(f => {
      const x = a[f.id], y = b[f.id];
      return x !== y && !(f.type === 'number' && x && y && Number(x) === Number(y));
    });
  }

  function checkResults() {
    $('stale').hidden = !latest || !changed(latest.values, read()).length;
  }
  document.addEventListener('input', checkResults);
  document.addEventListener('change', checkResults);
  window.addEventListener('pageshow', checkResults);
  // Capture before the existing click handler starts the worker. Only commit on success.
  $('runBtn').addEventListener('click', () => { pending = read(); }, true);
  App.options = {
    completed(result) {
      latest = {values: pending, result};
      checkResults();
      compare();
    }
  };

  $('resetInputs').onclick = () => {
    if (!confirm('Restore defaults and clear displayed results? Your baseline and saved inputs will be kept.')) return;
    App.sim.stopWorker();
    App.sim.resetUi(ready);
    pending = latest = App.state.simResults = null;
    apply(read(true));
    App.charts.destroy();
    document.querySelector('#yearTable tbody').replaceChildren();
    $('resultsCard').style.display = $('reportActionsCard').style.display = $('simProgress').style.display = 'none';
    $('simProgressFill').style.width = '0';
    $('compareRows').replaceChildren();
    App.sections.syncToggle();
  };

  function valid(f, v) {
    if (f.type === 'checkbox') return typeof v === 'boolean';
    if (f.options) return [...f.options].some(o => o.value === v);
    return typeof v === 'string' && (v === '' || /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v) && Number.isFinite(+v));
  }

  function storage(action) {
    const status = $('storageStatus');
    try {
      const data = localStorage.getItem(key);
      if (action === 'save') {
        if (data !== null && !confirm('Replace the saved inputs on this device?')) return;
        localStorage.setItem(key, JSON.stringify(read()));
        status.textContent = 'Inputs saved in this browser.';
      } else if (data === null) {
        status.textContent = 'No saved inputs in this browser.';
      } else if (action === 'delete') {
        if (!confirm('Delete the saved inputs from this browser?')) return;
        localStorage.removeItem(key);
        status.textContent = 'Saved inputs deleted.';
      } else {
        const values = JSON.parse(data);
        if (!fields.every(f => valid(f, values[f.id]))) throw new Error();
        if (!confirm('Replace current inputs with the saved values?')) return;
        apply(values);
        status.textContent = 'Saved inputs restored.';
      }
    } catch {
      status.textContent = 'Unable to ' + action + ' inputs. Check browser storage permissions or saved data.';
    }
  }
  for (const action of ['save', 'restore', 'delete']) {
    $(action + 'Inputs').onclick = () => storage(action);
  }

  $('saveBase').onclick = () => {
    if (baseline && !confirm('Replace your baseline with the last completed run?')) return;
    baseline = latest;
    compare();
  };
  $('clearBase').onclick = () => {
    if (!confirm('Clear the comparison baseline?')) return;
    baseline = null;
    compare();
  };

  const metrics = [
    ['succ', s => s.successPct, 1],
    ['withdrawRate', s => s.initialWithdrawalPct, 2],
    ['dashBal', s => s.portAtRet],
    ['med', s => s.p50.at(-1)],
    ['dashDD', s => s.worstDrawdownPct, 1],
    ['dashFail', s => s.failAge],
    ['dashSpend', s => s.adjFirstYearSpend],
    ['dashHealth', s => s.healthAtRet]
  ];

  function display(f, value) {
    if (f.options) return [...f.options].find(o => o.value === value).text;
    if (f.type === 'checkbox') return value ? 'Yes' : 'No';
    return value || 'Blank';
  }

  function compare() {
    const rows = $('compareRows');
    rows.replaceChildren();
    $('clearBase').hidden = !baseline;
    $('saveBase').textContent = baseline ? 'Replace Baseline' : 'Save as Baseline';
    $('saveBase').disabled = baseline === latest;
    $('compareStatus').textContent = !baseline
      ? 'Save the last completed run in this tab until you reload or close it.'
      : baseline === latest
        ? 'Baseline saved. Change inputs and run again to compare.'
        : 'Revised shows the last completed run. Monte Carlo sampling varies from run to run, even with identical inputs. Differences may reflect chance. Rates change in percentage points (pp).';
    if (!baseline || baseline === latest) return;

    function row(...cells) {
      const line = document.createElement('div');
      for (const cell of cells) {
        const span = document.createElement('span');
        span.textContent = cell;
        line.append(span);
      }
      rows.append(line);
    }
    row('Measure', 'Baseline', 'Revised', 'Change');
    for (const [id, get, digits] of metrics) {
      const age = id === 'dashFail';
      const format = v => age ? (v ?? 'None') : digits ? App.utils.pct(v, digits) : App.utils.currency(v);
      const round = v => digits ? +v.toFixed(digits) : Math.round(v);
      const a = get(baseline.result), b = get(latest.result);
      const delta = +(round(b) - round(a)).toFixed(digits || 0);
      const amount = age ? Math.abs(delta) + ' yr' : digits ? Math.abs(delta) + ' pp' : App.utils.currency(Math.abs(delta));
      const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
      row($(id).previousElementSibling.textContent, format(a), format(b), a == null || b == null ? '—' : sign + amount);
    }
    const changes = changed(baseline.values, latest.values);
    row(changes.length ? 'Changed assumptions' : 'No assumptions changed');
    for (const f of changes) {
      row(f.labels[0].textContent, display(f, baseline.values[f.id]), display(f, latest.values[f.id]));
    }
  }
});
