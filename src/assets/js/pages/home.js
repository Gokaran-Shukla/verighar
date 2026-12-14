// Home: swap the budget options when the visitor switches between Rent and Buy.

const form = document.querySelector('[data-hero-search]');
const budget = form && form.querySelector('[data-budget]');

const OPTIONS = {
  rent: [['', 'Any budget'], ['10000', 'Up to ₹10,000 / month'], ['20000', 'Up to ₹20,000 / month'], ['35000', 'Up to ₹35,000 / month']],
  sale: [['', 'Any budget'], ['4000000', 'Up to ₹40 Lakh'], ['7500000', 'Up to ₹75 Lakh'], ['15000000', 'Up to ₹1.5 Cr'], ['30000000', 'Up to ₹3 Cr']]
};

function fill(mode) {
  const keep = budget.value;
  budget.replaceChildren(...OPTIONS[mode].map(([value, label]) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    return o;
  }));
  if (OPTIONS[mode].some(([v]) => v === keep)) budget.value = keep;
}

if (form && budget) {
  form.addEventListener('change', (e) => {
    if (e.target.name === 'mode') fill(e.target.value === 'sale' ? 'sale' : 'rent');
  });
  // Drop empty fields so the results URL stays tidy.
  form.addEventListener('submit', () => {
    form.querySelectorAll('input[name], select[name]').forEach((el) => {
      if (el.type !== 'radio' && !el.value) el.disabled = true;
    });
    setTimeout(() => form.querySelectorAll(':disabled').forEach((el) => { el.disabled = false; }), 0);
  });
}
