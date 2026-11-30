const money = value => "C$ " + Number(value || 0).toLocaleString("es-NI", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, character => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[character]));

document.getElementById("menuToggle")?.addEventListener("click", event => {
  const nav = document.getElementById("mainNav");
  const isOpen = nav?.classList.toggle("show") || false;
  event.currentTarget.setAttribute("aria-expanded", String(isOpen));
});

function applySiteTheme() {
  document.body.classList.toggle("dark-mode", localStorage.getItem("tn_theme") === "dark");
}

applySiteTheme();

async function getMyProfile(userId) {
  const loadProfile = () => db.from("profiles")
    .select("role,full_name,avatar_url")
    .eq("id", userId)
    .maybeSingle();

  let { data: profile, error } = await loadProfile();
  if (error) throw error;

  if (!profile) {
    const { error: ensureError } = await db.rpc("ensure_my_profile");
    if (ensureError) throw ensureError;
    ({ data: profile, error } = await loadProfile());
    if (error) throw error;
    if (!profile) throw new Error("No se pudo crear el perfil de esta cuenta.");
  }

  return profile;
}

let siteSession = null;
let siteProfile = null;
let siteProfileTrigger = null;
let siteProfileMenu = null;

(async () => {
  if (!db) return;
  try {
    const { data: { session }, error } = await db.auth.getSession();
    if (error) throw error;
    const accountLink = document.getElementById("accountLink");
    if (!session || !accountLink) return;

    siteSession = session;
    siteProfile = await getMyProfile(session.user.id);
    accountLink.replaceWith(createProfileMenu());
    createProfileModals();
    renderSiteProfile();
    wireProfileControls();
  } catch (error) {
    console.error("No se pudo cargar el perfil de usuario.", error);
    const accountLink = document.getElementById("accountLink");
    if (accountLink) {
      accountLink.textContent = "Cuenta no disponible";
      accountLink.title = error.message || "No se pudo cargar el perfil.";
    }
  }
})();

function createProfileMenu() {
  const wrapper = document.createElement("div");
  wrapper.className = "site-profile-wrap";
  wrapper.innerHTML = `
    <button class="site-profile-trigger" id="siteProfileTrigger" type="button" aria-expanded="false" aria-controls="siteProfileMenu">
      <img class="site-profile-avatar" alt="" hidden>
      <span class="site-profile-initial">T</span>
      <span class="site-profile-trigger-name"></span>
      <span class="site-profile-chevron" aria-hidden="true">⌄</span>
    </button>
    <div class="site-account-menu" id="siteProfileMenu" hidden>
      <div class="site-account-summary">
        <img class="site-account-avatar" alt="" hidden>
        <span class="site-account-initial">T</span>
        <div><strong class="site-account-name"></strong><small class="site-account-email"></small></div>
      </div>
      <a class="site-account-destination"></a>
      <button type="button" data-profile-modal="siteAccountSettings">Ajustes de cuenta</button>
      <button type="button" data-profile-modal="sitePasswordSettings">Cambiar contraseña</button>
      <button type="button" id="siteThemeToggle" aria-pressed="false"><span id="siteThemeLabel">Activar modo oscuro</span><span class="site-theme-icon" aria-hidden="true">☾</span></button>
      <button class="site-account-logout" type="button" id="siteLogoutButton">Cerrar sesión</button>
    </div>`;
  return wrapper;
}

function createProfileModals() {
  document.body.insertAdjacentHTML("beforeend", `
    <div class="site-settings-backdrop hidden" id="siteAccountSettings" role="dialog" aria-modal="true" aria-labelledby="siteAccountTitle">
      <section class="site-settings-card">
        <button class="site-settings-close" type="button" data-close-site-modal aria-label="Cerrar">×</button>
        <span class="eyebrow">TU PERFIL</span><h2 id="siteAccountTitle">Ajustes de cuenta</h2>
        <p class="muted">Actualizá el nombre y la foto que aparecen en tu cuenta.</p>
        <form id="siteProfileForm" class="site-settings-form">
          <label>Nombre de usuario<input id="siteProfileName" name="full_name" required maxlength="120" autocomplete="name"></label>
          <label class="site-avatar-upload"><span><strong>Foto de perfil</strong><small>PNG, JPG o WEBP (máx. 5 MB)</small></span><input id="siteAvatarFile" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Elegir foto de perfil"><span class="site-avatar-preview"><img id="siteAvatarPreview" alt="Vista previa de foto" hidden><span>＋</span></span></label>
          <button class="btn btn-primary" type="submit">Guardar cambios</button><p class="form-message" id="siteProfileMessage" role="status"></p>
        </form>
      </section>
    </div>
    <div class="site-settings-backdrop hidden" id="sitePasswordSettings" role="dialog" aria-modal="true" aria-labelledby="sitePasswordTitle">
      <section class="site-settings-card">
        <button class="site-settings-close" type="button" data-close-site-modal aria-label="Cerrar">×</button>
        <span class="eyebrow">SEGURIDAD</span><h2 id="sitePasswordTitle">Cambiar contraseña</h2>
        <p class="muted">Elegí una contraseña nueva de al menos 6 caracteres.</p>
        <form id="sitePasswordForm" class="site-settings-form">
          <label>Nueva contraseña<input name="password" type="password" required minlength="6" autocomplete="new-password"></label>
          <label>Confirmar contraseña<input name="password_confirmation" type="password" required minlength="6" autocomplete="new-password"></label>
          <button class="btn btn-primary" type="submit">Actualizar contraseña</button><p class="form-message" id="sitePasswordMessage" role="status"></p>
        </form>
      </section>
    </div>`);
}

function renderSiteProfile() {
  const name = siteProfile.full_name || siteSession.user.email || "Mi perfil";
  const initial = name.trim().charAt(0).toUpperCase() || "T";
  const isStaff = siteProfile.role === "admin" || siteProfile.role === "worker";

  siteProfileTrigger = document.getElementById("siteProfileTrigger");
  siteProfileMenu = document.getElementById("siteProfileMenu");
  document.querySelector(".site-profile-trigger-name").textContent = name;
  document.querySelector(".site-account-name").textContent = name;
  document.querySelector(".site-account-email").textContent = siteSession.user.email || "";
  document.querySelector(".site-account-destination").textContent = isStaff ? "Panel de trabajo" : "Mi cuenta";
  document.querySelector(".site-account-destination").href = isStaff ? "trabajador.html" : "cliente.html";
  document.getElementById("siteProfileName").value = siteProfile.full_name || "";

  document.querySelectorAll(".site-profile-initial, .site-account-initial").forEach(element => {
    element.textContent = initial;
  });
  document.querySelectorAll(".site-profile-avatar, .site-account-avatar").forEach(image => {
    if (siteProfile.avatar_url) {
      image.src = siteProfile.avatar_url;
      image.hidden = false;
      image.parentElement.querySelector(image.classList.contains("site-profile-avatar") ? ".site-profile-initial" : ".site-account-initial").hidden = true;
    } else {
      image.removeAttribute("src");
      image.hidden = true;
      image.parentElement.querySelector(image.classList.contains("site-profile-avatar") ? ".site-profile-initial" : ".site-account-initial").hidden = false;
    }
  });

  const preview = document.getElementById("siteAvatarPreview");
  const previewWrap = preview.closest(".site-avatar-preview");
  if (preview.src.startsWith("blob:")) URL.revokeObjectURL(preview.src);
  if (siteProfile.avatar_url) {
    preview.src = siteProfile.avatar_url;
    preview.hidden = false;
    previewWrap.classList.add("has-image");
    previewWrap.querySelector("span").hidden = true;
  } else {
    preview.removeAttribute("src");
    preview.hidden = true;
    previewWrap.classList.remove("has-image");
    previewWrap.querySelector("span").hidden = false;
  }

  updateSiteThemeButton();
}

function updateSiteThemeButton() {
  const isDark = document.body.classList.contains("dark-mode");
  const toggle = document.getElementById("siteThemeToggle");
  if (!toggle) return;
  toggle.setAttribute("aria-pressed", String(isDark));
  document.getElementById("siteThemeLabel").textContent = isDark ? "Activar modo claro" : "Activar modo oscuro";
  document.querySelector(".site-theme-icon").textContent = isDark ? "☀" : "☾";
}

function wireProfileControls() {
  siteProfileTrigger.addEventListener("click", () => {
    const isOpen = !siteProfileMenu.hidden;
    siteProfileMenu.hidden = isOpen;
    siteProfileTrigger.setAttribute("aria-expanded", String(!isOpen));
  });

  document.addEventListener("click", event => {
    if (!event.target.closest(".site-profile-wrap")) closeSiteProfileMenu();
  });

  document.querySelectorAll("[data-profile-modal]").forEach(button => {
    button.addEventListener("click", () => {
      closeSiteProfileMenu();
      const modal = document.getElementById(button.dataset.profileModal);
      modal.classList.remove("hidden");
      modal.querySelector("input")?.focus();
    });
  });

  document.querySelectorAll("[data-close-site-modal]").forEach(button => {
    button.addEventListener("click", () => closeSiteModal(button.closest(".site-settings-backdrop")));
  });

  document.querySelectorAll(".site-settings-backdrop").forEach(modal => {
    modal.addEventListener("click", event => {
      if (event.target === modal) closeSiteModal(modal);
    });
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeSiteProfileMenu();
      document.querySelectorAll(".site-settings-backdrop:not(.hidden)").forEach(closeSiteModal);
    }
  });

  document.getElementById("siteThemeToggle").addEventListener("click", () => {
    document.body.classList.toggle("dark-mode");
    localStorage.setItem("tn_theme", document.body.classList.contains("dark-mode") ? "dark" : "light");
    updateSiteThemeButton();
  });

  document.getElementById("siteLogoutButton").addEventListener("click", async () => {
    const { error } = await db.auth.signOut();
    if (error) {
      alert(error.message);
      return;
    }
    location.href = "index.html";
  });

  document.getElementById("siteAvatarFile").addEventListener("change", event => {
    const file = event.currentTarget.files[0];
    const preview = document.getElementById("siteAvatarPreview");
    const wrapper = preview.closest(".site-avatar-preview");
    if (!file) return;
    if (preview.src.startsWith("blob:")) URL.revokeObjectURL(preview.src);
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
    wrapper.classList.add("has-image");
    wrapper.querySelector("span").hidden = true;
  });

  document.getElementById("siteProfileForm").addEventListener("submit", saveSiteProfile);
  document.getElementById("sitePasswordForm").addEventListener("submit", changeSitePassword);
}

function closeSiteProfileMenu() {
  if (!siteProfileMenu) return;
  siteProfileMenu.hidden = true;
  siteProfileTrigger.setAttribute("aria-expanded", "false");
}

function closeSiteModal(modal) {
  modal.classList.add("hidden");
}

async function saveSiteProfile(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = document.getElementById("siteProfileMessage");
  button.disabled = true;

  try {
    const fullName = document.getElementById("siteProfileName").value.trim();
    if (!fullName) throw new Error("El nombre de usuario es obligatorio.");

    const avatarFile = document.getElementById("siteAvatarFile").files[0];
    let avatarUrl = siteProfile.avatar_url;
    if (avatarFile) {
      if (avatarFile.size > 5 * 1024 * 1024) throw new Error("La imagen no puede superar 5 MB.");
      if (!["image/png", "image/jpeg", "image/webp"].includes(avatarFile.type)) {
        throw new Error("Elegí una imagen PNG, JPG o WEBP.");
      }
      const extension = avatarFile.type === "image/jpeg" ? "jpg" : avatarFile.type.split("/")[1];
      const path = `${siteSession.user.id}/avatar.${extension}`;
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

    siteProfile = { ...siteProfile, full_name: fullName, avatar_url: avatarUrl };
    if (document.getElementById("siteAvatarPreview").src.startsWith("blob:")) {
      URL.revokeObjectURL(document.getElementById("siteAvatarPreview").src);
    }
    document.getElementById("siteAvatarFile").value = "";
    renderSiteProfile();
    message.textContent = "Tu perfil se actualizó correctamente.";
  } catch (error) {
    message.textContent = error.message || "No se pudo actualizar el perfil.";
  } finally {
    button.disabled = false;
  }
}

async function changeSitePassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = document.getElementById("sitePasswordMessage");
  const formData = new FormData(form);
  const password = formData.get("password");
  button.disabled = true;

  try {
    if (password !== formData.get("password_confirmation")) {
      throw new Error("Las contraseñas no coinciden.");
    }
    const { error } = await db.auth.updateUser({ password });
    if (error) throw error;
    form.reset();
    message.textContent = "Tu contraseña se actualizó correctamente.";
  } catch (error) {
    message.textContent = error.message || "No se pudo cambiar la contraseña.";
  } finally {
    button.disabled = false;
  }
}
