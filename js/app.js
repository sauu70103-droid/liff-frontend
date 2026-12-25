/**
 * ============================================================================
 * 錦葳健康美學中心 - 前台主邏輯模組 (js/app.js)
 * V2.0 全面第二代基準版：
 *   1. 改採 liff.getIDToken() 官方驗簽 + 後端核發 6 小時 sessionToken
 *   2. 總署通道權限由後端 Staff_Auth 動態回傳，移除前端硬編碼 UID
 *   3. 修復 sendChangeRequest() 參數錯誤，動態渲染全面套用 escapeHtml()
 *   4. 點數錢包與遠端代付拆檔至 js/wallet.js
 * ============================================================================
 */

window.GAS_URL = "https://script.google.com/macros/s/AKfycbwApGqvuUMuERNtrlEr1NHSKxooH_fD9XF_t1v-iKg_gDJ0kRBqnrKodhjVlIWa-u16sw/exec";
const LIFF_ID = "2011305352-GK5jDrbh";

window.DEFAULT_AVATAR_SVG = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='50' fill='%23E8DFD5'/><circle cx='50' cy='38' r='18' fill='%23B9936C'/><path d='M20 88 C20 65 80 65 80 88' fill='%23B9936C'/></svg>";

window.userIdToken = "";
window.userDisplayName = "";
window.userPictureUrl = "";
window.frontSessionToken = "";
window.currentJwId = "";
window.currentMemberName = "";
window.remoteToken = null;

// 資安防護：全域 HTML 跳脫函式（防範 XSS 跨站腳本攻擊）
window.escapeHtml = function(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

// 統一安全通訊層：自動夾帶後端核發之 sessionToken
window.frontApiFetch = async function(action, payload = {}) {
  const res = await fetch(window.GAS_URL, {
    method: "POST",
    body: JSON.stringify({
      action: action,
      sessionToken: window.frontSessionToken || sessionStorage.getItem("jwSessionToken") || "",
      ...payload
    })
  });
  const data = await res.json();
  if (data && data.code === "SESSION_EXPIRED") {
    Swal.fire("憑證已逾時", "請重新載入頁面以更新登入狀態。", "warning").then(() => {
      window.location.reload();
    });
  }
  return data;
};

window.onload = function() {
  setupBookingInputs();

  const urlParams = new URLSearchParams(window.location.search);
  window.remoteToken = urlParams.get("token");

  const loadTimeout = setTimeout(() => {
    const loader = document.getElementById("loadingMsg");
    if (loader && !loader.classList.contains("hidden")) {
      loader.innerHTML = `
        <h3 style="color:#d9534f;">連線逾時或網路不穩</h3>
        <p style="font-size:14px; color:var(--text-muted);">請確認網路狀態後重新載入頁面。</p>
        <button onclick="window.location.reload()" style="margin-top:10px;">重新載入</button>
      `;
    }
  }, 8000);

  liff.init({ liffId: LIFF_ID }).then(() => {
    if (!liff.isLoggedIn()) {
      clearTimeout(loadTimeout);
      liff.login();
    } else {
      getUserDataAndLogin(loadTimeout);
    }
  }).catch(() => {
    clearTimeout(loadTimeout);
    document.getElementById("loadingMsg").innerHTML = "<h3>LIFF 載入失敗，請確認網路連線</h3><button onclick='window.location.reload()'>重試</button>";
  });
};

function setupBookingInputs() {
  const todayString = new Date(new Date().getTime() - (new Date().getTimezoneOffset() * 60000)).toISOString().split("T")[0];
  document.getElementById("date1").min = todayString;
  document.getElementById("date2").min = todayString;
  document.getElementById("date3").min = todayString;

  let optionsHtml = '<option value="">時間</option>';
  for (let h = 9; h <= 16; h++) {
    const hour = h.toString().padStart(2, "0");
    optionsHtml += `<option value="${hour}:00">${hour}:00</option>`;
    optionsHtml += `<option value="${hour}:30">${hour}:30</option>`;
  }
  optionsHtml += '<option value="17:00">17:00</option>';
  document.getElementById("time1").innerHTML = optionsHtml;
  document.getElementById("time2").innerHTML = optionsHtml;
  document.getElementById("time3").innerHTML = optionsHtml;
}

function getUserDataAndLogin(loadTimeout) {
  window.userIdToken = liff.getIDToken() || "";
  if (!window.userIdToken) {
    if (loadTimeout) clearTimeout(loadTimeout);
    Swal.fire("驗證失敗", "無法取得 LINE 官方驗證憑證，請從官方 LINE 重新開啟。", "warning");
    return;
  }

  liff.getProfile().then(profile => {
    window.userDisplayName = profile.displayName || "";
    window.userPictureUrl = profile.pictureUrl || "";

    const bindNameInput = document.getElementById("bindNameInput");
    if (bindNameInput && !bindNameInput.value) {
      bindNameInput.value = window.userDisplayName;
    }

    fetch(window.GAS_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "autoLogin",
        idToken: window.userIdToken,
        displayName: window.userDisplayName
      })
    })
    .then(res => res.json())
    .then(data => {
      if (loadTimeout) clearTimeout(loadTimeout);
      if (data && data.status === "success") {
        window.frontSessionToken = data.sessionToken || "";
        sessionStorage.setItem("jwSessionToken", window.frontSessionToken);
        window.currentJwId = data.profile.id;
        window.currentMemberName = data.profile.name;

        if (window.remoteToken && typeof window.handleRemoteSignToken === "function") {
          document.getElementById("loadingMsg").classList.add("hidden");
          window.handleRemoteSignToken(window.remoteToken);
        } else {
          document.getElementById("loadingMsg").classList.add("hidden");
          renderDashboard(data);
        }
      } else if (data && data.status === "unbound") {
        document.getElementById("loadingMsg").classList.add("hidden");
        document.getElementById("bindSection").classList.remove("hidden");
      } else {
        document.getElementById("loadingMsg").classList.add("hidden");
        Swal.fire("驗證異常", (data && data.message) || "無法完成自動登入，請重新開啟。", "error");
      }
    }).catch(() => {
      if (loadTimeout) clearTimeout(loadTimeout);
      Swal.fire("錯誤", "網路錯誤，請重新開啟。", "error");
    });
  }).catch(() => {
    if (loadTimeout) clearTimeout(loadTimeout);
    Swal.fire("錯誤", "無法讀取 LINE 基本資料，請重新開啟。", "error");
  });
}

function bindAccount() {
  const rawPhone = document.getElementById("phoneInput").value.replace(/\D/g, "");
  const customName = (document.getElementById("bindNameInput").value || "").trim() || window.userDisplayName;

  if (rawPhone.length !== 10 || !rawPhone.startsWith("09")) {
    Swal.fire("提示", "請輸入完整的 10 碼手機號碼 (09開頭)！", "warning");
    return;
  }

  document.getElementById("bindSection").classList.add("hidden");
  document.getElementById("loadingMsg").classList.remove("hidden");
  document.getElementById("loadingMsg").innerHTML = "<h3>綁定資料中...</h3>";

  fetch(window.GAS_URL, {
    method: "POST",
    body: JSON.stringify({
      action: "bindAccount",
      idToken: window.userIdToken || liff.getIDToken() || "",
      phone: rawPhone,
      displayName: window.userDisplayName,
      customName: customName
    })
  })
  .then(res => res.json())
  .then(data => {
    document.getElementById("loadingMsg").classList.add("hidden");
    if (data && data.status === "success") {
      window.frontSessionToken = data.sessionToken || "";
      sessionStorage.setItem("jwSessionToken", window.frontSessionToken);
      window.currentJwId = data.profile.id;
      window.currentMemberName = data.profile.name;
      Swal.fire("成功", "綁定成功！歡迎回家", "success");
      if (window.remoteToken && typeof window.handleRemoteSignToken === "function") {
        window.handleRemoteSignToken(window.remoteToken);
      } else {
        renderDashboard(data);
      }
    } else {
      Swal.fire("綁定未完成", (data && data.message) || "請確認資料後重試。", "warning");
      document.getElementById("bindSection").classList.remove("hidden");
    }
  }).catch(() => {
    document.getElementById("loadingMsg").classList.add("hidden");
    document.getElementById("bindSection").classList.remove("hidden");
    Swal.fire("錯誤", "網路連線異常，請稍後再試。", "error");
  });
}

function renderStaffHub(staffAccess) {
  const adminHub = document.getElementById("adminHub");
  const btnMiddle = document.getElementById("btnHubMiddle");
  const btnStore = document.getElementById("btnHubStore");
  if (!adminHub) return;

  if (staffAccess && staffAccess.isStaff) {
    adminHub.classList.remove("hidden");
    adminHub.style.display = "block";
    if (btnMiddle) {
      if (staffAccess.authMiddle) btnMiddle.classList.remove("hidden");
      else btnMiddle.classList.add("hidden");
    }
    if (btnStore) {
      if (staffAccess.authStore) btnStore.classList.remove("hidden");
      else btnStore.classList.add("hidden");
    }
  } else {
    adminHub.classList.add("hidden");
    adminHub.style.display = "none";
  }
}

function renderDashboard(data) {
  document.getElementById("mainSystem").classList.remove("hidden");
  sessionStorage.setItem("jwProfile", JSON.stringify(data.profile));

  renderStaffHub(data.staffAccess);

  const avatarEl = document.getElementById("memberAvatar");
  if (avatarEl) {
    avatarEl.src = (window.userPictureUrl && window.userPictureUrl.trim() !== "") ? window.userPictureUrl : window.DEFAULT_AVATAR_SVG;
  }

  const effectiveName = (data.profile.name && !data.profile.name.includes("新會員"))
    ? data.profile.name
    : (window.userDisplayName || "尊貴會員");
  window.currentMemberName = effectiveName;

  document.getElementById("displayName").textContent = effectiveName + "，歡迎回家！";
  document.getElementById("userJwId").textContent = data.profile.id || "";
  document.getElementById("displayTier").textContent = data.profile.tier || "一般會員";
  document.getElementById("displayPartner").textContent = data.profile.partner ? ("特約：" + data.profile.partner) : "無特約";
  document.getElementById("displayPackages").textContent = data.profile.packages || 0;
  document.getElementById("displayPhone").textContent = data.profile.phone || "尚未填寫";

  if (data.profile.birthday) {
    const d = new Date(data.profile.birthday);
    if (!isNaN(d)) document.getElementById("editBirthday").value = d.toISOString().split("T")[0];
  }

  document.getElementById("editName").value = effectiveName;
  document.getElementById("editPhone").value = data.profile.phone || "";
  document.getElementById("editGender").value = data.profile.gender || "";

  if (!data.profile.phone || !data.profile.birthday || !data.profile.gender) {
    document.getElementById("profileEditCard").classList.remove("hidden");
    document.getElementById("toggleEditBtn").textContent = "隱藏修改表單";
  } else {
    document.getElementById("profileEditCard").classList.add("hidden");
    document.getElementById("toggleEditBtn").textContent = "修改個人資料";
  }

  // 渲染預約動態（全面 XSS 跳脫）
  const bookingContainer = document.getElementById("upcomingBookingsContainer");
  let bookingHtml = "";
  const allUpcoming = [];
  if (data.confirmedBookings) allUpcoming.push(...data.confirmedBookings);
  if (data.pendingBookings) allUpcoming.push(...data.pendingBookings);
  if (data.cancelledBookings) allUpcoming.push(...data.cancelledBookings);

  if (allUpcoming.length > 0) {
    allUpcoming.forEach(b => {
      const lightColor = ["green", "blue", "yellow", "red"].includes(b.light) ? b.light : "yellow";
      const safeTime = window.escapeHtml(b.time || "");
      const safeService = window.escapeHtml(b.service || "");
      const safeStatus = window.escapeHtml(b.status || "");
      const safeTherapist = window.escapeHtml(b.therapist || "由中心安排");
      const safeNewTime = window.escapeHtml(b.newTime || "");

      const statusHtml = `<span class="status-text ${lightColor}">${getIcon(lightColor)} ${safeStatus}</span>`;
      let extraInfo = "";
      if (lightColor === "green" || lightColor === "blue") extraInfo = `安排師傅：${safeTherapist}`;
      else if (lightColor === "yellow") extraInfo = (b.status === "處理改期要求中" && safeNewTime) ? `👉 期望新時間：<strong style="color:var(--yellow-light);">${safeNewTime}</strong>` : "請等候中心回覆確認";
      else if (lightColor === "red") extraInfo = "此時段無空檔或已取消，請重新預約或洽客服";

      bookingHtml += `
        <div class="booking-box ${lightColor}">
          <div class="title">${safeTime} - ${safeService}</div>
          <div class="detail">${statusHtml} | ${extraInfo}</div>
          ${lightColor !== "red" ? `
          <div style="text-align: right; padding-right: 8px;">
            ${(lightColor === "green" || lightColor === "blue") ? `<button class="btn-small" onclick="goToCheckIn('${safeTime}', '${safeService}')" style="margin-right: 5px; background:var(--green-light);">我要報到</button>` : ""}
            <button class="btn-small btn-outline" onclick="changeBookingHandler('${safeTime}', '${safeService}', 'modify')">要求改期</button>
            <button class="btn-small btn-secondary" onclick="changeBookingHandler('${safeTime}', '${safeService}', 'cancel')" style="margin-left: 5px;">取消</button>
          </div>` : ""}
        </div>
      `;
    });
  } else {
    bookingHtml = "<p style='color: var(--text-muted); font-size: 14px;'>目前無未來的預約紀錄。</p>";
  }
  bookingContainer.innerHTML = bookingHtml;

  // 渲染調理紀錄（全面 XSS 跳脫）
  const historyContainer = document.getElementById("historyList");
  historyContainer.innerHTML = "";
  if (data.history && data.history.length > 0) {
    data.history.forEach(record => {
      let contentHtml = "";
      if (record.focusAreas && record.focusAreas !== "無") {
        contentHtml += `<div style="margin: 8px 0; padding: 8px; background: var(--secondary-bg); border-radius: 6px; font-size: 14px;"><strong style="color:var(--primary-color);">📌 當次加強重點：</strong><br>${window.escapeHtml(record.focusAreas)}</div>`;
      }
      historyContainer.innerHTML += `
        <div class="record-item">
          <strong>🗓️ ${window.escapeHtml(record.date || "")}</strong> | 師傅：${window.escapeHtml(record.therapist || "")}<br>
          <span style="color: var(--text-muted); font-size: 14px;">方案：${window.escapeHtml(record.serviceType || "")}</span>
          ${contentHtml}
        </div>
      `;
    });
  } else {
    historyContainer.innerHTML = "<p style='color: var(--text-muted);'>尚無調理紀錄。</p>";
  }
}

function getIcon(light) {
  if (light === "green") return "✅";
  if (light === "blue") return "🔵";
  if (light === "red") return "❌";
  return "⏳";
}

function goToGeneralCheckIn() {
  window.location.href = "checkin.html?time=" + encodeURIComponent("未指定預約") + "&service=" + encodeURIComponent("一般報到");
}
function goToCheckIn(timeStr, serviceStr) {
  window.location.href = "checkin.html?time=" + encodeURIComponent(timeStr) + "&service=" + encodeURIComponent(serviceStr);
}

function changeBookingHandler(timeStr, serviceStr, actionType) {
  if (actionType === "modify") {
    let timeOptions = '<option value="">時間</option>';
    for (let h = 9; h <= 16; h++) {
      const hour = h.toString().padStart(2, "0");
      timeOptions += `<option value="${hour}:00">${hour}:00</option>`;
      timeOptions += `<option value="${hour}:30">${hour}:30</option>`;
    }
    timeOptions += '<option value="17:00">17:00</option>';

    Swal.fire({
      title: "申請改期",
      html: `
        <p style="font-size:14px; color:#8C7B70;">原預約：${window.escapeHtml(timeStr)}<br>方案：${window.escapeHtml(serviceStr)}</p>
        <p style="font-size:15px; margin-bottom:5px; text-align:left;">請選擇您期望的新日期與時間：</p>
        <div style="display:flex; gap:10px;">
          <input type="date" id="swal-date" class="swal2-input" style="margin:0; width:50%; font-size:15px;">
          <select id="swal-time" class="swal2-select" style="margin:0; width:50%; display:flex; font-size:15px;">
            ${timeOptions}
          </select>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: "送出改期要求",
      cancelButtonText: "返回",
      confirmButtonColor: "#B9936C",
      didOpen: () => {
        document.getElementById("swal-date").min = new Date(new Date().getTime() - (new Date().getTimezoneOffset() * 60000)).toISOString().split("T")[0];
      },
      preConfirm: () => {
        const date = document.getElementById("swal-date").value;
        const time = document.getElementById("swal-time").value;
        if (!date || !time) {
          Swal.showValidationMessage("請完整選擇新的日期與時間喔！");
          return false;
        }
        return `${date} ${time}`;
      }
    }).then(result => {
      if (result.isConfirmed) sendChangeRequest(timeStr, serviceStr, actionType, result.value);
    });
  } else {
    Swal.fire({
      title: "確認取消預約？",
      text: `原預約：${timeStr} (${serviceStr})`,
      icon: "warning",
      input: "text",
      inputPlaceholder: "可簡單描述取消原因 (選填)",
      showCancelButton: true,
      confirmButtonText: "確定取消",
      cancelButtonText: "返回",
      confirmButtonColor: "#d33"
    }).then(result => {
      if (result.isConfirmed) sendChangeRequest(timeStr, serviceStr, actionType, result.value || "無提供原因");
    });
  }
}

async function sendChangeRequest(timeStr, serviceStr, actionType, userMessage) {
  document.getElementById("loadingMsg").classList.remove("hidden");
  document.getElementById("mainSystem").classList.add("hidden");

  try {
    const res = await window.frontApiFetch("changeBooking", {
      bookingTime: timeStr,
      serviceType: serviceStr,
      changeType: actionType,
      userMessage: userMessage
    });
    if (res && res.status === "success") {
      Swal.fire("已送出", "系統已同步更新您的需求，請稍待中心回覆😌", "success");
    } else {
      Swal.fire("提示", (res && res.message) || "異動送出失敗", "warning");
    }
  } catch (e) {
    Swal.fire("錯誤", "網路錯誤，請稍後再試。", "error");
  } finally {
    getUserDataAndLogin();
  }
}

function toggleEditForm() {
  const editCard = document.getElementById("profileEditCard");
  const toggleBtn = document.getElementById("toggleEditBtn");
  if (editCard.classList.contains("hidden")) {
    editCard.classList.remove("hidden");
    toggleBtn.textContent = "隱藏修改表單";
  } else {
    editCard.classList.add("hidden");
    toggleBtn.textContent = "修改個人資料";
  }
}

async function updateProfile() {
  const name = document.getElementById("editName").value.trim();
  const birthday = document.getElementById("editBirthday").value;
  const gender = document.getElementById("editGender").value;
  if (!name) {
    Swal.fire("提示", "請輸入您的姓名！", "warning");
    return;
  }

  Swal.fire({ title: "儲存中...", allowOutsideClick: false, didOpen: () => Swal.showLoading() });

  try {
    const data = await window.frontApiFetch("updateProfile", {
      name: name,
      birthday: birthday,
      gender: gender
    });
    if (data && data.status === "success") {
      Swal.fire("成功", "個人資料已更新！系統將永久優先顯示您設定的姓名。", "success");
      renderDashboard(data);
    } else {
      Swal.fire("錯誤", (data && data.message) || "更新失敗", "error");
    }
  } catch (e) {
    Swal.fire("錯誤", "網路連線異常，請稍後再試。", "error");
  }
}

async function submitBooking() {
  const therapist = document.getElementById("therapistType").value;
  const date1 = document.getElementById("date1").value, time1 = document.getElementById("time1").value;
  const date2 = document.getElementById("date2").value, time2 = document.getElementById("time2").value;
  const date3 = document.getElementById("date3").value, time3 = document.getElementById("time3").value;
  const serviceType = document.getElementById("serviceType").value;
  const remarks = document.getElementById("bookingRemarks").value;

  if (!therapist) { Swal.fire("提示", "請選擇指定師傅！", "warning"); return; }
  if (!date1 || !time1) { Swal.fire("提示", "期望時間 1 為必填！", "warning"); return; }

  const fullTime1 = `${date1} ${time1}`;
  const fullTime2 = (date2 && time2) ? `${date2} ${time2}` : "";
  const fullTime3 = (date3 && time3) ? `${date3} ${time3}` : "";

  Swal.fire({ title: "處理中...", text: "正在送出您的預約", allowOutsideClick: false, didOpen: () => Swal.showLoading() });

  try {
    const data = await window.frontApiFetch("submitBooking", {
      therapist: therapist,
      time1: fullTime1,
      time2: fullTime2,
      time3: fullTime3,
      serviceType: serviceType,
      remarks: remarks
    });

    if (data && data.status === "success") {
      Swal.fire({
        icon: "success",
        title: "預約請求已送出！",
        html: '<p style="font-size:15px;">請務必在官方 LINE <b>回傳一個貼圖或發送訊息</b>，以便我們為您確認保留時段與後續聯繫。</p>',
        showCancelButton: true,
        confirmButtonText: "回到 LINE 聊天室",
        cancelButtonText: "繼續留在系統",
        confirmButtonColor: "#B9936C"
      }).then(result => {
        if (result.isConfirmed) liff.closeWindow();
      });

      document.getElementById("therapistType").value = "由中心安排 (不指定)";
      document.getElementById("date1").value = ""; document.getElementById("time1").value = "";
      document.getElementById("date2").value = ""; document.getElementById("time2").value = "";
      document.getElementById("date3").value = ""; document.getElementById("time3").value = "";
      document.getElementById("bookingRemarks").value = "";
      document.getElementById("loadingMsg").classList.remove("hidden");
      document.getElementById("mainSystem").classList.add("hidden");
      getUserDataAndLogin();
    } else {
      Swal.fire("錯誤", (data && data.message) || "預約送出失敗", "error");
    }
  } catch (e) {
    Swal.fire("錯誤", "網路連線異常，請稍後再試。", "error");
  }
}

function switchTab(tabIndex) {
  document.querySelectorAll(".tab-content").forEach(el => el.classList.add("hidden"));
  document.querySelectorAll(".tab-btn").forEach(el => el.classList.remove("active"));
  document.getElementById("tab" + tabIndex).classList.remove("hidden");
  document.getElementById("btnTab" + tabIndex).classList.add("active");
}

function openLightbox(imageSrc) {
  const overlay = document.getElementById("globalLightbox");
  const imgElement = document.getElementById("lightboxImage");
  if (overlay && imgElement) {
    imgElement.src = imageSrc;
    overlay.style.display = "flex";
  }
}

function closeLightbox() {
  const overlay = document.getElementById("globalLightbox");
  if (overlay) {
    overlay.style.display = "none";
    document.getElementById("lightboxImage").src = "";
  }
}
