let categories = [];
let purchaseProducts = [];
let currentUser = null;
let currentProfile = null;

const productList = document.getElementById("adminProducts");
const promoList = document.getElementById("adminPromos");
const profileMenu = document.getElementById("profileMenu");
const profileTrigger = document.getElementById("profileTrigger");

(async () => {
  const { data: { session }, error: sessionError } = await db.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) {
    location.replace("login.html");
    return;
  }

  currentUser = session.user;
  const profile = await getMyProfile(currentUser.id);
  if (!["worker", "admin"].includes(profile?.role)) {
    alert("Tu cuenta no tiene autorización de trabajador.");
    await db.auth.signOut();
    location.replace("login.html");
    return;
  }

  currentProfile = profile;
  renderProfile();
  applySavedTheme();
  await loadCategories();
  await renderLists();
  await loadPurchaseProducts();
  addPurchaseLine();
  await loadWeeklyReport().catch(showReportError);
})().catch(error => {
  console.error(error);
  document.getElementById("staffGreeting").textContent =
    `No se pudo cargar el panel: ${error.message || "error inesperado"}`;
});

function renderProfile() {
  const name = currentProfile.full_name || currentUser.email || "Mi perfil";
  const roleName = currentProfile.role === "admin" ? "administrador" : "trabajador";
  const headerAvatar = document.getElementById("headerAvatar");
  const accountAvatar = document.getElementById("accountAvatarPreview");
  const accountAvatarPreview = accountAvatar.closest(".file-upload-preview");
  const avatarFallback = document.getElementById("headerAvatarFallback");
  const initial = name.trim().charAt(0).toUpperCase() || "T";

  document.getElementById("staffGreeting").textContent =
    `Sesión de ${roleName}: ${currentProfile.full_name || currentUser.email}`;
  document.getElementById("headerProfileName").textContent = name;
  document.getElementById("menuProfileName").textContent = name;
  document.getElementById("menuProfileEmail").textContent = currentUser.email || "";
  document.getElementById("accountName").value = currentProfile.full_name || "";
  avatarFallback.textContent = initial;

  if (currentProfile.avatar_url) {
    headerAvatar.src = currentProfile.avatar_url;
    headerAvatar.hidden = false;
    accountAvatar.src = currentProfile.avatar_url;
    accountAvatar.hidden = false;
    accountAvatarPreview.classList.add("has-image");
    avatarFallback.hidden = true;
  } else {
    headerAvatar.hidden = true;
    accountAvatar.hidden = true;
    accountAvatarPreview.classList.remove("has-image");
    avatarFallback.hidden = false;
  }
}

async function loadCategories() {
  const { data, error } = await db.from("categories")
    .select("id,name")
    .eq("is_active", true)
    .order("name");
  if (error) throw error;
  categories = data || [];
  document.getElementById("productCategory").innerHTML =
    categories.map(category => `<option value="${category.id}">${escapeHTML(category.name)}</option>`).join("");
  document.getElementById("promoCategory").innerHTML =
    '<option value="">Todas las categorías</option>' +
    categories.map(category => `<option value="${category.id}">${escapeHTML(category.name)}</option>`).join("");
}

async function uploadImage(file, bucket) {
  if (!file || !file.size) return null;
  if (file.size > 5 * 1024 * 1024) throw new Error("La imagen no puede superar 5 MB.");
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Elegí una imagen PNG, JPG o WEBP.");
  }

  const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
  const path = `${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const { error } = await db.storage.from(bucket).upload(path, file, {
    upsert: false,
    contentType: file.type
  });
  if (error) throw error;
  return db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

document.getElementById("productForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  const message = document.getElementById("productMessage");

  try {
    const formData = new FormData(event.target);
    const image = await uploadImage(formData.get("image"), "product-images");
    const payload = {
      name: formData.get("name").trim(),
      category_id: Number(formData.get("category_id")),
      price: Number(formData.get("price")),
      previous_price: formData.get("previous_price") ? Number(formData.get("previous_price")) : null,
      stock: Number(formData.get("stock")),
      description: formData.get("description"),
      main_image: image,
      is_featured: formData.get("is_featured") === "on",
      is_active: true
    };
    const { error } = await db.from("products").insert(payload);
    if (error) throw error;
    event.target.reset();
    resetUploadPreview(event.target);
    message.textContent = "Producto guardado y publicado.";
    await renderLists();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.getElementById("promoForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  const message = document.getElementById("promoMessage");

  try {
    const formData = new FormData(event.target);
    const image = await uploadImage(formData.get("image"), "promotion-images");
    const payload = {
      title: formData.get("title").trim(),
      category_id: formData.get("category_id") ? Number(formData.get("category_id")) : null,
      description: formData.get("description"),
      discount_percent: formData.get("discount_percent") ? Number(formData.get("discount_percent")) : null,
      image_url: image,
      start_date: new Date().toISOString(),
      end_date: formData.get("end_date") ? new Date(formData.get("end_date")).toISOString() : null,
      is_active: true
    };
    const { error } = await db.from("promotions").insert(payload);
    if (error) throw error;
    event.target.reset();
    resetUploadPreview(event.target);
    message.textContent = "Promoción publicada.";
    await renderLists();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

async function renderLists() {
  const [products, promotions] = await Promise.all([
    db.from("products").select("id,name,price,stock,is_active,categories(name)").order("created_at", { ascending: false }),
    db.from("promotions").select("id,title,is_active,discount_percent,categories(name)").order("created_at", { ascending: false })
  ]);
  if (products.error) throw products.error;
  if (promotions.error) throw promotions.error;

  productList.innerHTML = (products.data || []).map(product =>
    `<div class="admin-row"><div><strong>${escapeHTML(product.name)}</strong><small>${escapeHTML(product.categories?.name || "Sin categoría")} · ${money(product.price)} · Stock: ${product.stock}</small></div><button class="delete-button" data-product="${product.id}" data-active="${product.is_active}">${product.is_active ? "Despublicar" : "Publicar"}</button></div>`
  ).join("") || '<p class="empty-list">No hay productos registrados.</p>';
  promoList.innerHTML = (promotions.data || []).map(promotion =>
    `<div class="admin-row"><div><strong>${escapeHTML(promotion.title)}</strong><small>${escapeHTML(promotion.categories?.name || "Todas")} · ${promotion.discount_percent ?? 0}%</small></div><button class="delete-button" data-promo="${promotion.id}" data-active="${promotion.is_active}">${promotion.is_active ? "Desactivar" : "Activar"}</button></div>`
  ).join("") || '<p class="empty-list">No hay promociones registradas.</p>';
}

document.addEventListener("click", async event => {
  const productButton = event.target.closest("[data-product]");
  const promoButton = event.target.closest("[data-promo]");
  if (!productButton && !promoButton) return;

  const button = productButton || promoButton;
  button.disabled = true;
  try {
    const table = productButton ? "products" : "promotions";
    const id = Number(button.dataset[productButton ? "product" : "promo"]);
    const isActive = button.dataset.active === "true";
    const { error } = await db.from(table).update({ is_active: !isActive }).eq("id", id);
    if (error) throw error;
    await renderLists();
  } catch (error) {
    alert(error.message);
  } finally {
    button.disabled = false;
  }
});

profileTrigger.addEventListener("click", () => {
  const isOpen = !profileMenu.hidden;
  profileMenu.hidden = isOpen;
  profileTrigger.setAttribute("aria-expanded", String(!isOpen));
});

document.addEventListener("click", event => {
  if (!event.target.closest(".profile-menu-wrap")) closeProfileMenu();
});

function closeProfileMenu() {
  profileMenu.hidden = true;
  profileTrigger.setAttribute("aria-expanded", "false");
}

document.querySelectorAll("[data-open-modal]").forEach(button => {
  button.addEventListener("click", () => {
    closeProfileMenu();
    const modal = document.getElementById(button.dataset.openModal);
    modal.classList.remove("hidden");
    modal.querySelector("input")?.focus();
  });
});

document.querySelectorAll("[data-close-modal]").forEach(button => {
  button.addEventListener("click", () => closeModal(button.closest(".staff-modal-backdrop")));
});

document.querySelectorAll(".staff-modal-backdrop").forEach(modal => {
  modal.addEventListener("click", event => {
    if (event.target === modal) closeModal(modal);
  });
});

function closeModal(modal) {
  modal.classList.add("hidden");
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeProfileMenu();
    document.querySelectorAll(".staff-modal-backdrop:not(.hidden)").forEach(closeModal);
  }
});

document.getElementById("themeToggle").addEventListener("click", () => {
  const isDark = document.body.classList.toggle("dark-mode");
  localStorage.setItem("tn_theme", isDark ? "dark" : "light");
  updateThemeButton(isDark);
});

function applySavedTheme() {
  const isDark = localStorage.getItem("tn_theme") === "dark" || localStorage.getItem("tn_staff_theme") === "dark";
  document.body.classList.toggle("dark-mode", isDark);
  if (isDark) localStorage.setItem("tn_theme", "dark");
  updateThemeButton(isDark);
}

function updateThemeButton(isDark) {
  document.getElementById("themeToggle").setAttribute("aria-pressed", String(isDark));
  document.getElementById("themeToggleLabel").textContent = isDark ? "Activar modo claro" : "Activar modo oscuro";
  document.querySelector(".theme-icon").textContent = isDark ? "☀" : "☾";
}

document.querySelectorAll('.file-upload input[type="file"]').forEach(input => {
  input.addEventListener("change", () => {
    const file = input.files[0];
    const preview = input.closest(".file-upload").querySelector(".file-upload-preview");
    const image = preview.querySelector("img");
    if (!file) {
      if (image.src.startsWith("blob:")) URL.revokeObjectURL(image.src);
      image.removeAttribute("src");
      image.hidden = true;
      preview.classList.remove("has-image");
      return;
    }
    image.src = URL.createObjectURL(file);
    image.hidden = false;
    preview.classList.add("has-image");
  });
});

function resetUploadPreview(form) {
  form.querySelectorAll('.file-upload input[type="file"]').forEach(input => {
    const preview = input.closest(".file-upload").querySelector(".file-upload-preview");
    const image = preview.querySelector("img");
    if (image.src.startsWith("blob:")) URL.revokeObjectURL(image.src);
    image.removeAttribute("src");
    image.hidden = true;
    preview.classList.remove("has-image");
  });
}

document.getElementById("accountForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  const message = document.getElementById("accountMessage");
  button.disabled = true;

  try {
    const fullName = document.getElementById("accountName").value.trim();
    if (!fullName) throw new Error("El nombre de usuario es obligatorio.");

    const avatarFile = document.getElementById("avatarInput").files[0];
    let avatarUrl = currentProfile.avatar_url;
    if (avatarFile) {
      const extension = avatarFile.type === "image/jpeg" ? "jpg" : avatarFile.type.split("/")[1];
      if (avatarFile.size > 5 * 1024 * 1024) throw new Error("La imagen no puede superar 5 MB.");
      if (!["image/png", "image/jpeg", "image/webp"].includes(avatarFile.type)) {
        throw new Error("Elegí una imagen PNG, JPG o WEBP.");
      }
      const path = `${currentUser.id}/avatar.${extension}`;
      const { error: uploadError } = await db.storage.from("profile-avatars").upload(path, avatarFile, {
        upsert: true,
        cacheControl: "0",
        contentType: avatarFile.type
      });
      if (uploadError) throw uploadError;
      avatarUrl = `${db.storage.from("profile-avatars").getPublicUrl(path).data.publicUrl}?v=${Date.now()}`;
    }

    const { error } = await db.rpc("update_my_profile", {
      p_full_name: fullName,
      p_avatar_url: avatarUrl
    });
    if (error) throw error;

    currentProfile = { ...currentProfile, full_name: fullName, avatar_url: avatarUrl };
    resetUploadPreview(event.target);
    renderProfile();
    message.textContent = "Tu perfil se actualizó correctamente.";
  } catch (error) {
    message.textContent = error.message || "No se pudo actualizar el perfil.";
  } finally {
    button.disabled = false;
  }
});

document.getElementById("passwordForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  const message = document.getElementById("passwordMessage");
  const formData = new FormData(event.target);
  const password = formData.get("password");
  button.disabled = true;

  try {
    if (password !== formData.get("password_confirmation")) {
      throw new Error("Las contraseñas no coinciden.");
    }
    const { error } = await db.auth.updateUser({ password });
    if (error) throw error;
    event.target.reset();
    message.textContent = "Tu contraseña se actualizó correctamente.";
  } catch (error) {
    message.textContent = error.message || "No se pudo cambiar la contraseña.";
  } finally {
    button.disabled = false;
  }
});

document.getElementById("staffMenuToggle").addEventListener("click", event => {
  const nav = document.getElementById("staffNav");
  const isOpen = nav.classList.toggle("show");
  event.currentTarget.setAttribute("aria-expanded", String(isOpen));
});

document.getElementById("logoutButton").addEventListener("click", async () => {
  const { error } = await db.auth.signOut();
  if (error) {
    alert(error.message);
    return;
  }
  location.href = "index.html";
});

async function loadPurchaseProducts() {
  const { data, error } = await db.from("products")
    .select("id,name")
    .eq("is_active", true)
    .order("name");
  if (error) throw error;
  purchaseProducts = data || [];
}

function addPurchaseLine() {
  const container = document.getElementById("purchaseLines");
  const row = document.createElement("div");
  row.className = "purchase-line";

  const options = purchaseProducts.map(product =>
    `<option value="${product.id}">${escapeHTML(product.name)}</option>`
  ).join("");
  row.innerHTML = `<label>Producto<select data-purchase-product required>${options || '<option value="">No hay productos activos</option>'}</select></label><label>Cantidad<input data-purchase-quantity type="number" min="1" step="1" value="1" required></label><label>Costo unitario<input data-purchase-cost type="number" min="0" step="0.01" value="0" required></label><button class="remove-purchase-line" type="button" aria-label="Quitar producto" title="Quitar producto">×</button>`;
  container.appendChild(row);
  updatePurchaseEstimate();
}

document.getElementById("addPurchaseLine").addEventListener("click", () => {
  addPurchaseLine();
});

document.getElementById("purchaseLines").addEventListener("click", event => {
  const removeButton = event.target.closest(".remove-purchase-line");
  if (!removeButton) return;
  const rows = document.querySelectorAll(".purchase-line");
  if (rows.length === 1) {
    rows[0].querySelector("[data-purchase-quantity]").value = "1";
    rows[0].querySelector("[data-purchase-cost]").value = "0";
    updatePurchaseEstimate();
    return;
  }
  removeButton.closest(".purchase-line").remove();
  updatePurchaseEstimate();
});

document.getElementById("purchaseLines").addEventListener("input", updatePurchaseEstimate);
document.getElementById("purchaseLines").addEventListener("change", updatePurchaseEstimate);

function updatePurchaseEstimate() {
  const rows = document.querySelectorAll(".purchase-line");
  const total = [...rows].reduce((sum, row) => {
    const quantity = Number(row.querySelector("[data-purchase-quantity]").value || 0);
    const cost = Number(row.querySelector("[data-purchase-cost]").value || 0);
    return sum + quantity * cost;
  }, 0);
  document.getElementById("purchaseEstimate").textContent = money(total);
}

document.getElementById("supplierPurchaseForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  const message = document.getElementById("purchaseMessage");
  button.disabled = true;
  let purchaseId;

  try {
    if (!purchaseProducts.length) {
      throw new Error("No hay productos activos para agregar a la compra.");
    }
    const formData = new FormData(event.target);
    const items = [...document.querySelectorAll(".purchase-line")].map(row => ({
      product_id: Number(row.querySelector("[data-purchase-product]").value),
      quantity: Number(row.querySelector("[data-purchase-quantity]").value),
      unit_cost: Number(row.querySelector("[data-purchase-cost]").value)
    }));
    if (!items.length || items.some(item =>
      !Number.isInteger(item.product_id) || !Number.isInteger(item.quantity) ||
      item.quantity < 1 || !Number.isFinite(item.unit_cost) || item.unit_cost < 0
    )) {
      throw new Error("Revisá los productos, cantidades y costos de la compra.");
    }

    const { data, error } = await db.rpc("register_supplier_purchase", {
      p_supplier_name: formData.get("supplier_name").trim(),
      p_invoice_number: formData.get("invoice_number").trim() || null,
      p_notes: formData.get("notes").trim() || null,
      p_items: items
    });
    if (error) throw error;

    purchaseId = data;
    event.target.reset();
    document.getElementById("purchaseLines").replaceChildren();
    addPurchaseLine();
    message.textContent = `Compra #${purchaseId} guardada. Las existencias de los productos fueron actualizadas.`;
  } catch (error) {
    message.textContent = error.message || "No se pudo registrar la compra.";
    return;
  } finally {
    button.disabled = false;
  }

  try {
    await Promise.all([renderLists(), loadPurchaseProducts()]);
  } catch (error) {
    message.textContent = `La compra #${purchaseId} se guardó, pero no se pudieron actualizar los listados: ${error.message}`;
  }
  try {
    await loadWeeklyReport();
  } catch (error) {
    showReportError(error);
    message.textContent = `La compra #${purchaseId} se guardó, pero el reporte no se pudo actualizar: ${error.message}`;
  }
});

document.getElementById("refreshReports").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await loadWeeklyReport();
  } catch (error) {
    showReportError(error);
  } finally {
    button.disabled = false;
  }
});

async function loadWeeklyReport() {
  const message = document.getElementById("reportMessage");
  message.textContent = "Actualizando reportes...";
  const { data, error } = await db.rpc("get_weekly_report");
  if (error) throw error;

  renderWeeklyReport(data);
  const updatedAt = new Date().toLocaleTimeString("es-NI", { hour: "2-digit", minute: "2-digit" });
  message.textContent = `Reporte actualizado a las ${updatedAt}. Los datos corresponden a esta semana.`;
}

function showReportError(error) {
  console.error(error);
  document.getElementById("reportMessage").textContent =
    `No se pudieron cargar los reportes: ${error.message || "error inesperado"}. Revisá que hayas ejecutado SUPABASE_REPORTES_SQL.txt en Supabase.`;
}

function renderWeeklyReport(report) {
  if (!report || typeof report !== "object") {
    throw new Error("Supabase devolvió un reporte vacío o inválido.");
  }

  const periodStart = new Date(report.week_start);
  const periodEnd = new Date(new Date(report.week_end).getTime() - 1);
  document.getElementById("reportPeriod").textContent =
    `Del ${periodStart.toLocaleDateString("es-NI")} al ${periodEnd.toLocaleDateString("es-NI")}`;

  const stats = [
    { label: "Valor de pedidos", value: money(report.sales_total), detail: `${report.sales_count} pedidos de clientes` },
    { label: "Pedidos de clientes", value: Number(report.sales_count || 0).toLocaleString("es-NI"), detail: `${Number(report.items_sold || 0).toLocaleString("es-NI")} unidades solicitadas` },
    { label: "Gasto en proveedores", value: money(report.supplier_purchases_total), detail: `${report.supplier_purchases_count} compras registradas` },
    { label: "Compras a proveedores", value: Number(report.supplier_purchases_count || 0).toLocaleString("es-NI"), detail: "Registros de esta semana" },
    { label: "Usuarios con sesión", value: Number(report.logged_in_users || 0).toLocaleString("es-NI"), detail: "Usuarios únicos esta semana" },
    { label: "Inicios de sesión", value: Number(report.login_count || 0).toLocaleString("es-NI"), detail: "Accesos registrados esta semana" }
  ];
  document.getElementById("reportStats").innerHTML = stats.map(stat =>
    `<article class="report-stat"><span class="report-stat-label">${escapeHTML(stat.label)}</span><strong class="report-stat-value">${escapeHTML(stat.value)}</strong><small class="report-stat-detail">${escapeHTML(stat.detail)}</small></article>`
  ).join("");

  renderDailyReport(report.daily || []);
  const sales = report.recent_sales || [];
  document.getElementById("weeklySalesRows").innerHTML = sales.map(order =>
    `<tr><td>#${escapeHTML(order.id)}</td><td>${escapeHTML(order.customer_name || "Cliente")}</td><td>${escapeHTML(order.status || "Registrado")}</td><td>${money(order.total)}</td></tr>`
  ).join("") || '<tr><td class="empty-report-row" colspan="4">No hay pedidos de clientes esta semana.</td></tr>';

  const purchases = report.recent_supplier_purchases || [];
  document.getElementById("weeklyPurchasesRows").innerHTML = purchases.map(purchase => {
    const items = (purchase.items || []).map(item =>
      `${Number(item.quantity)} × ${escapeHTML(item.name)}`
    ).join(", ") || "—";
    return `<tr><td>${escapeHTML(purchase.supplier_name)}${purchase.invoice_number ? `<small class="report-invoice">Factura ${escapeHTML(purchase.invoice_number)}</small>` : ""}</td><td>${items}</td><td>${formatReportDate(purchase.purchased_at)}</td><td>${money(purchase.total)}</td></tr>`;
  }).join("") || '<tr><td class="empty-report-row" colspan="4">No hay compras a proveedores esta semana.</td></tr>';
}

function renderDailyReport(days) {
  const maxAmount = Math.max(1, ...days.flatMap(day => [
    Number(day.sales_total || 0),
    Number(day.supplier_purchases_total || 0)
  ]));

  document.getElementById("dailyReport").innerHTML = days.map(day => {
    const sales = Number(day.sales_total || 0);
    const purchases = Number(day.supplier_purchases_total || 0);
    const salesWidth = sales ? Math.max(2, sales / maxAmount * 100) : 0;
    const purchasesWidth = purchases ? Math.max(2, purchases / maxAmount * 100) : 0;
    const date = formatReportDate(day.report_date, { weekday: "long", day: "numeric", month: "short" });
    return `<div class="daily-report-row"><strong class="daily-report-date">${escapeHTML(date)}</strong><div class="daily-report-metrics"><div class="daily-metric"><span>Pedidos · ${Number(day.orders_count || 0)}</span><div class="report-bar"><span style="width:${salesWidth}%"></span></div><strong>${money(sales)}</strong></div><div class="daily-metric purchase-metric"><span>Compras · ${Number(day.supplier_purchases_count || 0)}</span><div class="report-bar"><span style="width:${purchasesWidth}%"></span></div><strong>${money(purchases)}</strong></div></div></div>`;
  }).join("") || '<p class="muted">No hay actividad registrada esta semana.</p>';
}

function formatReportDate(value, options = { day: "numeric", month: "short" }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(value))
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("es-NI", options);
}
