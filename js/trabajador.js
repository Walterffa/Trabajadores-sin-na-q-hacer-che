let categories = [];
let currentUser = null;
let currentProfile = null;
let latestSalesReport = null;
let currentReportPeriod = "week";
let pendingExportFormat = null;
let reservationScanner = null;
let reservationScanBusy = false;
let knownPendingReservationIds = null;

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
  await loadWeeklyReport().catch(showReportError);
  await refreshReservations().catch(showReservationError);
  await updatePushButtonState().catch(error => {
    console.error("No se pudo revisar la suscripción de notificaciones.", error);
    document.getElementById("reservationStaffMessage").textContent =
      `No se pudo revisar el estado de las notificaciones: ${error.message || "error inesperado"}.`;
  });
  window.setInterval(() => refreshReservations().catch(showReservationError), 30000);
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
  document.getElementById("createAdminMenuItem").hidden = currentProfile.role !== "admin";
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

document.getElementById("adminUserForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = event.submitter;
  const message = document.getElementById("adminUserMessage");
  const formData = new FormData(form);
  const password = formData.get("password");
  button.disabled = true;
  message.textContent = "Creando cuenta...";

  try {
    if (currentProfile.role !== "admin") {
      throw new Error("Solo un administrador puede crear otra cuenta de administrador.");
    }
    if (password !== formData.get("password_confirmation")) {
      throw new Error("Las contraseñas no coinciden.");
    }

    const { data, error } = await db.functions.invoke("create-admin-user", {
      body: {
        full_name: formData.get("full_name").trim(),
        email: formData.get("email").trim(),
        password
      }
    });
    if (error) {
      let errorMessage = error.message;
      if (error.context && typeof error.context.json === "function") {
        const details = await error.context.json().catch(() => null);
        if (details?.error) errorMessage = details.error;
      }
      throw new Error(errorMessage || "No se pudo crear la cuenta.");
    }
    if (!data?.email) {
      throw new Error("La función no confirmó la creación de la cuenta.");
    }

    form.reset();
    message.textContent = `Cuenta de administrador creada para ${data.email}.`;
  } catch (error) {
    message.textContent = error.message || "No se pudo crear la cuenta.";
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

document.getElementById("refreshReports").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    if (currentReportPeriod === "week") {
      await loadWeeklyReport();
    } else {
      await loadSalesReport(currentReportPeriod);
    }
  } catch (error) {
    showReportError(error);
  } finally {
    button.disabled = false;
  }
});

document.getElementById("exportReportExcel").addEventListener("click", () => {
  openReportPeriodModal("excel");
});

document.getElementById("exportReportWord").addEventListener("click", () => {
  openReportPeriodModal("word");
});

document.getElementById("exportReportPdf").addEventListener("click", () => {
  openReportPeriodModal("pdf");
});

function openReportPeriodModal(format) {
  if (!latestSalesReport) {
    showExportError(new Error("Primero cargá los reportes."));
    return;
  }
  pendingExportFormat = format;
  document.getElementById("reportPeriodMessage").textContent = "";
  document.getElementById("reportPeriodModal").classList.remove("hidden");
  document.querySelector('[data-report-period="day"]').focus();
}

document.querySelectorAll("[data-report-period]").forEach(button => {
  button.addEventListener("click", async () => {
    const format = pendingExportFormat;
    const period = button.dataset.reportPeriod;
    const modal = document.getElementById("reportPeriodModal");
    const periodMessage = document.getElementById("reportPeriodMessage");
    if (!format) return;

    document.querySelectorAll("[data-report-period]").forEach(option => {
      option.disabled = true;
    });
    periodMessage.textContent = "Cargando las ventas del periodo...";

    try {
      await loadSalesReport(period);
      pendingExportFormat = null;
      closeModal(modal);
      if (format === "pdf") {
        document.getElementById("reportExportMessage").textContent =
          "En el diálogo de impresión, elegí «Guardar como PDF».";
        window.print();
      } else {
        exportReportFile(format);
      }
    } catch (error) {
      console.error("No se pudo cargar el reporte del periodo.", error);
      periodMessage.textContent =
        `No se pudo generar el reporte: ${error.message || "error inesperado"}. Revisá que hayas ejecutado SUPABASE_REPORTES_SQL.txt en Supabase.`;
    } finally {
      document.querySelectorAll("[data-report-period]").forEach(option => {
        option.disabled = false;
      });
    }
  });
});

async function loadWeeklyReport() {
  const message = document.getElementById("reportMessage");
  message.textContent = "Actualizando reportes...";
  const { data, error } = await db.rpc("get_weekly_report");
  if (error) throw error;

  renderSalesReport(data, "week");
  const updatedAt = new Date().toLocaleTimeString("es-NI", { hour: "2-digit", minute: "2-digit" });
  message.textContent = `Reporte actualizado a las ${updatedAt}. Los datos corresponden a esta semana.`;
}

async function loadSalesReport(period) {
  const message = document.getElementById("reportMessage");
  message.textContent = `Cargando ventas ${periodDescriptor(period)}...`;
  const { data, error } = await db.rpc("get_sales_report", { p_period: period });
  if (error) throw error;

  renderSalesReport(data, period);
  currentReportPeriod = period;
  const updatedAt = new Date().toLocaleTimeString("es-NI", { hour: "2-digit", minute: "2-digit" });
  message.textContent =
    `Reporte de ventas ${periodDescriptor(period)} actualizado a las ${updatedAt}.`;
}

function periodDescriptor(period) {
  return {
    day: "del día",
    week: "de esta semana",
    month: "de este mes"
  }[period] || "del periodo";
}

function showReportError(error) {
  console.error(error);
  document.getElementById("reportMessage").textContent =
    `No se pudieron cargar los reportes: ${error.message || "error inesperado"}. Revisá que hayas ejecutado SUPABASE_REPORTES_SQL.txt en Supabase.`;
}

function renderSalesReport(report, period = "week") {
  if (!report || typeof report !== "object") {
    throw new Error("Supabase devolvió un reporte vacío o inválido.");
  }
  latestSalesReport = report;
  currentReportPeriod = period;

  const periodStart = new Date(report.period_start || report.week_start);
  const periodEnd = new Date(new Date(report.period_end || report.week_end).getTime() - 1);
  const periodDateText = period === "day"
    ? periodStart.toLocaleDateString("es-NI", { day: "numeric", month: "long", year: "numeric" })
    : period === "month"
      ? periodStart.toLocaleDateString("es-NI", { month: "long", year: "numeric" })
      : `del ${periodStart.toLocaleDateString("es-NI")} al ${periodEnd.toLocaleDateString("es-NI")}`;
  const periodTitle = {
    day: "Reporte diario",
    week: "Reporte semanal",
    month: "Reporte mensual"
  }[period] || "Reporte";
  document.getElementById("reportPeriod").textContent =
    `${periodTitle} · ${periodDateText}`;

  const stats = [
    { label: "Valor de pedidos", value: money(report.sales_total), detail: `${report.sales_count} pedidos de clientes` },
    { label: "Pedidos de clientes", value: Number(report.sales_count || 0).toLocaleString("es-NI"), detail: `${Number(report.items_sold || 0).toLocaleString("es-NI")} unidades solicitadas` },
    { label: "Usuarios con sesión", value: Number(report.logged_in_users || 0).toLocaleString("es-NI"), detail: `Usuarios únicos ${periodDescriptor(period)}` },
    { label: "Inicios de sesión", value: Number(report.login_count || 0).toLocaleString("es-NI"), detail: `Accesos ${periodDescriptor(period)}` }
  ];
  document.getElementById("reportStats").innerHTML = stats.map(stat =>
    `<article class="report-stat"><span class="report-stat-label">${escapeHTML(stat.label)}</span><strong class="report-stat-value">${escapeHTML(stat.value)}</strong><small class="report-stat-detail">${escapeHTML(stat.detail)}</small></article>`
  ).join("");

  renderDailyReport(report.daily || []);
  const sales = report.recent_sales || [];
  document.getElementById("weeklySalesRows").innerHTML = sales.map(order =>
    `<tr><td>#${escapeHTML(order.id)}</td><td>${escapeHTML(order.customer_name || "Cliente")}</td><td>${escapeHTML(order.status || "Registrado")}</td><td>${money(order.total)}</td></tr>`
  ).join("") || '<tr><td class="empty-report-row" colspan="4">No hay pedidos de clientes en este periodo.</td></tr>';

  document.querySelectorAll(".report-export").forEach(button => {
    button.disabled = false;
  });
}

function renderDailyReport(days) {
  const maxSales = Math.max(1, ...days.map(day => Number(day.sales_total || 0)));
  const maxLogins = Math.max(1, ...days.map(day => Number(day.login_count || 0)));

  document.getElementById("dailyReport").innerHTML = days.map(day => {
    const sales = Number(day.sales_total || 0);
    const loginCount = Number(day.login_count || 0);
    const salesWidth = sales ? Math.max(2, sales / maxSales * 100) : 0;
    const loginsWidth = loginCount ? Math.max(2, loginCount / maxLogins * 100) : 0;
    const date = formatReportDate(day.report_date, { weekday: "long", day: "numeric", month: "short" });
    return `<div class="daily-report-row"><strong class="daily-report-date">${escapeHTML(date)}</strong><div class="daily-report-metrics"><div class="daily-metric"><span>Pedidos · ${Number(day.orders_count || 0)}</span><div class="report-bar"><span style="width:${salesWidth}%"></span></div><strong>${money(sales)}</strong></div><div class="daily-metric login-metric"><span>Accesos · ${loginCount}</span><div class="report-bar"><span style="width:${loginsWidth}%"></span></div><strong>${Number(day.logged_in_users || 0)} usuarios</strong></div></div></div>`;
  }).join("") || '<p class="muted">No hay actividad registrada en este periodo.</p>';
}

function formatReportDate(value, options = { day: "numeric", month: "short" }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(value))
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("es-NI", options);
}

function exportReportFile(format) {
  try {
    const report = getReportExportModel();
    const content = format === "excel"
      ? createExcelReport(report)
      : createWordReport(report);
    const mimeType = format === "excel"
      ? "application/vnd.ms-excel;charset=utf-8"
      : "application/msword;charset=utf-8";
    const extension = format === "excel" ? "xls" : "doc";
    downloadReport(content, mimeType, extension);
    document.getElementById("reportExportMessage").textContent =
      `Reporte ${format === "excel" ? "Excel" : "Word"} descargado.`;
  } catch (error) {
    showExportError(error);
  }
}

function getReportExportModel() {
  if (!latestSalesReport) {
    throw new Error("Primero cargá los reportes.");
  }

  const report = latestSalesReport;
  const itemsSold = safeReportNumber(report.items_sold);
  const periodTitle = {
    day: "diario",
    week: "semanal",
    month: "mensual"
  }[currentReportPeriod] || "de ventas";
  return {
    periodTitle,
    periodKey: currentReportPeriod,
    period: document.getElementById("reportPeriod").textContent,
    stats: [
      {
        label: "Valor de pedidos",
        value: safeReportNumber(report.sales_total),
        display: money(report.sales_total),
        detail: `${safeReportNumber(report.sales_count)} pedidos de clientes`
      },
      {
        label: "Pedidos de clientes",
        value: safeReportNumber(report.sales_count),
        display: safeReportNumber(report.sales_count).toLocaleString("es-NI"),
        detail: `${itemsSold.toLocaleString("es-NI")} unidades solicitadas`
      },
      {
        label: "Usuarios con sesión",
        value: safeReportNumber(report.logged_in_users),
        display: safeReportNumber(report.logged_in_users).toLocaleString("es-NI"),
        detail: `Usuarios únicos ${periodDescriptor(currentReportPeriod)}`
      },
      {
        label: "Inicios de sesión",
        value: safeReportNumber(report.login_count),
        display: safeReportNumber(report.login_count).toLocaleString("es-NI"),
        detail: `Accesos ${periodDescriptor(currentReportPeriod)}`
      }
    ],
    days: (Array.isArray(report.daily) ? report.daily : []).map(day => ({
      date: formatReportDate(day.report_date, { day: "2-digit", month: "short", year: "numeric" }),
      orders: safeReportNumber(day.orders_count),
      sales: safeReportNumber(day.sales_total),
      items: safeReportNumber(day.items_sold),
      logins: safeReportNumber(day.login_count),
      users: safeReportNumber(day.logged_in_users)
    })),
    orders: (Array.isArray(report.recent_sales) ? report.recent_sales : []).map(order => ({
      id: `#${String(order.id ?? "")}`,
      customer: order.customer_name || "Cliente",
      status: order.status || "Registrado",
      total: safeReportNumber(order.total),
      date: formatReportDate(order.created_at, { day: "2-digit", month: "short", year: "numeric" })
    }))
  };
}

function createExcelReport(report) {
  const summaryRows = report.stats.map(stat => [stat.label, stat.value, stat.detail]);
  const dailyRows = report.days.map(day =>
    [day.date, day.orders, day.sales, day.items, day.logins, day.users]
  );
  const orderRows = report.orders.map(order =>
    [order.id, order.customer, order.status, order.total, order.date]
  );
  const sections = [
    `<h1>Reporte ${escapeHTML(report.periodTitle)} TechNova</h1><p>${escapeHTML(report.period)}</p>`,
    `<h2>Resumen</h2>${createExportTable(["Indicador", "Valor", "Detalle"], summaryRows)}`,
    `<h2>Actividad diaria</h2>${createExportTable(["Fecha", "Pedidos", "Total pedidos (C$)", "Unidades", "Accesos", "Usuarios únicos"], dailyRows)}`,
    `<h2>Pedidos de clientes</h2>${createExportTable(["Pedido", "Cliente", "Estado", "Total (C$)", "Fecha"], orderRows)}`
  ].join("");

  return `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"><style>body{font-family:Arial,sans-serif;color:#142332}h1{color:#087e79}h2{margin-top:24px;color:#102638}table{border-collapse:collapse;margin:8px 0 20px;width:100%}th,td{border:1px solid #cbd6d5;padding:7px;text-align:left}th{background:#eaf3f1;color:#102638}td.number{mso-number-format:"0.00"}</style></head><body>${sections}</body></html>`;
}

function createWordReport(report) {
  const summaryRows = report.stats.map(stat =>
    `<tr><th>${escapeHTML(stat.label)}</th><td>${escapeHTML(stat.display)}</td><td>${escapeHTML(stat.detail)}</td></tr>`
  ).join("");
  const dailyRows = report.days.map(day =>
    `<tr><td>${escapeHTML(day.date)}</td><td>${day.orders}</td><td>${escapeHTML(money(day.sales))}</td><td>${day.items}</td><td>${day.logins}</td><td>${day.users}</td></tr>`
  ).join("") || '<tr><td colspan="6">Sin actividad en este periodo.</td></tr>';
  const orderRows = report.orders.map(order =>
    `<tr><td>${escapeHTML(order.id)}</td><td>${escapeHTML(order.customer)}</td><td>${escapeHTML(order.status)}</td><td>${escapeHTML(money(order.total))}</td><td>${escapeHTML(order.date)}</td></tr>`
  ).join("") || '<tr><td colspan="5">No hay pedidos de clientes en este periodo.</td></tr>';

  return `<!doctype html><html><head><meta charset="UTF-8"><style>body{font-family:Arial,sans-serif;color:#172534;font-size:10pt}h1{color:#087e79;font-size:22pt}h2{margin-top:22pt;color:#102638;font-size:15pt}p{color:#53636b}table{border-collapse:collapse;margin:8pt 0 18pt;width:100%}th,td{border:1px solid #cbd6d5;padding:6pt;text-align:left}th{background:#eaf3f1}</style></head><body><h1>Reporte ${escapeHTML(report.periodTitle)} TechNova</h1><p>${escapeHTML(report.period)}</p><h2>Resumen</h2><table><thead><tr><th>Indicador</th><th>Valor</th><th>Detalle</th></tr></thead><tbody>${summaryRows}</tbody></table><h2>Actividad diaria</h2><table><thead><tr><th>Fecha</th><th>Pedidos</th><th>Total</th><th>Unidades</th><th>Accesos</th><th>Usuarios únicos</th></tr></thead><tbody>${dailyRows}</tbody></table><h2>Pedidos de clientes</h2><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Estado</th><th>Total</th><th>Fecha</th></tr></thead><tbody>${orderRows}</tbody></table></body></html>`;
}

function createExportTable(headers, rows) {
  const headerCells = headers.map(header => `<th>${escapeHTML(header)}</th>`).join("");
  const bodyRows = rows.map(row =>
    `<tr>${row.map(value => {
      if (typeof value === "number") {
        return `<td class="number">${safeReportNumber(value)}</td>`;
      }
      const text = String(value ?? "");
      const safeText = /^[\u0000-\u0020]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `<td>${escapeHTML(safeText)}</td>`;
    }).join("")}</tr>`
  ).join("") || `<tr><td colspan="${headers.length}">Sin datos.</td></tr>`;
  return `<table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;
}

function safeReportNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function downloadReport(content, mimeType, extension) {
  const date = new Date().toISOString().slice(0, 10);
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `technova-reporte-${currentReportPeriod}-${date}.${extension}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showExportError(error) {
  console.error("No se pudo exportar el reporte.", error);
  document.getElementById("reportExportMessage").textContent =
    `No se pudo exportar el reporte: ${error.message || "error inesperado"}.`;
}

document.getElementById("refreshReservations").addEventListener("click", () => {
  refreshReservations().catch(showReservationError);
});

document.getElementById("enableStaffNotifications").addEventListener("click", enableStaffPush);
document.getElementById("startReservationScanner").addEventListener("click", startReservationScanner);
document.getElementById("stopReservationScanner").addEventListener("click", () => {
  stopReservationScanner().catch(showReservationError);
});

document.getElementById("manualReservationForm").addEventListener("submit", async event => {
  event.preventDefault();
  await redeemReservationCode(document.getElementById("manualReservationCode").value);
});

async function refreshReservations() {
  const message = document.getElementById("reservationStaffMessage");
  message.textContent = "Actualizando reservas...";
  const { data: reservations, error } = await db.rpc("get_staff_reservations");
  if (error) throw error;

  const list = document.getElementById("staffReservations");
  const count = document.getElementById("pendingReservationCount");
  const pending = Array.isArray(reservations) ? reservations : [];
  count.textContent = String(pending.length);
  if (!pending.length) {
    list.innerHTML = '<p class="muted">No hay reservas pendientes.</p>';
  } else {
    const { data: items, error: itemsError } = await db.from("reservation_items")
      .select("reservation_id,product_name,quantity")
      .in("reservation_id", pending.map(reservation => reservation.id));
    if (itemsError) throw itemsError;
    const itemsByReservation = new Map();
    (items || []).forEach(item => {
      const reservationItems = itemsByReservation.get(item.reservation_id) || [];
      reservationItems.push(item);
      itemsByReservation.set(item.reservation_id, reservationItems);
    });
    list.replaceChildren();
    pending.forEach(reservation => {
      const card = document.createElement("article");
      card.className = "reservation-row";
      const details = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = reservation.customer_name || "Cliente";
      const meta = document.createElement("small");
      meta.textContent = `Reserva #${reservation.id} · creada ${new Date(reservation.created_at).toLocaleString("es-NI")} · vence ${new Date(reservation.expires_at).toLocaleString("es-NI")}`;
      const productList = document.createElement("p");
      productList.textContent = (itemsByReservation.get(reservation.id) || [])
        .map(item => `${item.quantity} × ${item.product_name}`).join(" | ");
      details.append(title, meta, productList);
      card.append(details);
      list.append(card);
    });
  }

  const nowKnownIds = new Set(pending.map(reservation => String(reservation.id)));
  const hasNewReservation = knownPendingReservationIds &&
    [...nowKnownIds].some(id => !knownPendingReservationIds.has(id));
  knownPendingReservationIds = nowKnownIds;
  if (hasNewReservation) {
    message.textContent = "Llegó una nueva reserva. Revisá los detalles antes de atenderla.";
  } else {
    message.textContent = `${pending.length} reserva${pending.length === 1 ? "" : "s"} pendiente${pending.length === 1 ? "" : "s"} · actualizado ${new Date().toLocaleTimeString("es-NI", { hour: "2-digit", minute: "2-digit" })}.`;
  }
}

function showReservationError(error) {
  console.error("No se pudieron cargar o procesar las reservas.", error);
  document.getElementById("reservationStaffMessage").textContent =
    `No se pudieron actualizar las reservas: ${error.message || "error inesperado"}. Revisá que hayas ejecutado SUPABASE_RESERVAS_QR_SQL.txt.`;
}

async function updatePushButtonState() {
  const button = document.getElementById("enableStaffNotifications");
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    button.disabled = true;
    document.getElementById("reservationStaffMessage").textContent =
      "Este navegador no permite notificaciones push. Las reservas siguen disponibles en el panel mientras esté abierto.";
    return;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  if (registration && await registration.pushManager.getSubscription()) {
    button.textContent = "Actualizar suscripción de notificaciones";
  }
}

async function enableStaffPush() {
  const button = document.getElementById("enableStaffNotifications");
  const message = document.getElementById("reservationStaffMessage");
  button.disabled = true;
  message.textContent = "Activando notificaciones...";
  try {
    const localHosts = ["localhost", "127.0.0.1", "::1"];
    if (location.protocol !== "https:" && !localHosts.includes(location.hostname)) {
      throw new Error("Las notificaciones push requieren HTTPS o localhost.");
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("El navegador no concedió permiso para mostrar notificaciones.");

    const { data: vapid, error: keyError } = await db.functions.invoke(
      "send-reservation-notification",
      { body: { action: "get-vapid-key" } }
    );
    if (keyError) throw keyError;
    if (!vapid?.publicKey) throw new Error("La función de notificaciones no tiene configurada la clave pública VAPID.");

    const registration = await navigator.serviceWorker.register("service-worker.js");
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidKey(vapid.publicKey)
    });
    const { error } = await db.from("staff_push_subscriptions").upsert({
      user_id: currentUser.id,
      endpoint: subscription.endpoint,
      subscription: subscription.toJSON(),
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id,endpoint" });
    if (error) throw error;
    message.textContent = "Notificaciones activadas. Este dispositivo avisará cuando llegue una reserva.";
    button.textContent = "Actualizar suscripción de notificaciones";
  } catch (error) {
    console.error("No se pudo activar la suscripción push.", error);
    message.textContent = `No se pudieron activar las notificaciones: ${error.message || "error inesperado"}.`;
  } finally {
    button.disabled = false;
  }
}

function decodeVapidKey(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const encoded = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(encoded);
  return Uint8Array.from(raw, character => character.charCodeAt(0));
}

async function startReservationScanner() {
  const startButton = document.getElementById("startReservationScanner");
  const stopButton = document.getElementById("stopReservationScanner");
  const result = document.getElementById("reservationScanResult");
  if (typeof Html5Qrcode !== "function") {
    result.textContent = "No se pudo cargar el lector QR. Revisá la conexión e intentá de nuevo.";
    return;
  }
  startButton.disabled = true;
  result.textContent = "Solicitando acceso a la cámara...";
  try {
    reservationScanner = new Html5Qrcode("reservationScanner");
    await reservationScanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 230, height: 230 } },
      decodedText => {
        if (reservationScanBusy) return;
        reservationScanBusy = true;
        stopReservationScanner()
          .catch(error => console.error("No se pudo cerrar el escáner.", error))
          .finally(() => redeemReservationCode(decodedText).finally(() => { reservationScanBusy = false; }));
      },
      () => {}
    );
    stopButton.hidden = false;
    result.textContent = "Enfocá el QR de la reserva dentro del marco.";
  } catch (error) {
    reservationScanner = null;
    result.textContent = `No se pudo abrir la cámara: ${error.message || "revisá los permisos del navegador"}.`;
  } finally {
    startButton.disabled = false;
  }
}

async function stopReservationScanner() {
  if (!reservationScanner) return;
  const scanner = reservationScanner;
  reservationScanner = null;
  if (scanner.isScanning) await scanner.stop();
  await scanner.clear();
  document.getElementById("stopReservationScanner").hidden = true;
}

async function redeemReservationCode(rawCode) {
  const result = document.getElementById("reservationScanResult");
  const code = String(rawCode || "").trim().replace(/^TNRES:/i, "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(code)) {
    result.textContent = "El código QR no tiene un formato de reserva válido.";
    return;
  }
  result.textContent = "Verificando y canjeando la reserva...";
  try {
    const { data: reservation, error } = await db.rpc("redeem_reservation", { p_reservation_code: code });
    if (error) throw error;
    const products = (reservation.items || []).map(item =>
      `<li>${escapeHTML(item.quantity)} × ${escapeHTML(item.name)} · ${money(item.subtotal)}</li>`
    ).join("");
    result.innerHTML = `<strong>Reserva canjeada para ${escapeHTML(reservation.customer_name || "Cliente")}.</strong><ul>${products}</ul>`;
    document.getElementById("manualReservationCode").value = "";
    await refreshReservations();
  } catch (error) {
    console.error("No se pudo canjear la reserva.", error);
    result.textContent = error.message || "No se pudo validar la reserva.";
  }
}
