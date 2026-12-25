/**
 * ============================================================================
 * 錦葳健康美學中心 - 前台點數錢包與遠端代付模組 (js/wallet.js)
 * V2.0 全面第二代基準版（拆檔自 app.js）：
 *   1. 對齊後台批次列 PointWallets 彙算結果與 PointTransactions 存摺明細
 *   2. 全面改用 window.frontApiFetch() 夾帶後端核發之 sessionToken
 *   3. 存摺動態渲染全面套用 window.escapeHtml() 防範 XSS 注入
 *   4. 完整保留遠端代付授權簽名板與防空簽檢查
 * ============================================================================
 */

let currentWalletTotal = 0;
let remoteSignPad = null;

window.loadWalletData = async function() {
  const passbookEl = document.getElementById("passbookList");
  if (passbookEl) {
    passbookEl.innerHTML = "<p style='text-align:center; color:var(--text-muted);'>資料同步中...</p>";
  }

  try {
    const data = await window.frontApiFetch("getWalletDashboardData", {});
    if (data && data.status === "success" && data.wallet) {
      currentWalletTotal = Number(data.wallet.total) || 0;
      document.getElementById("walletTotal").innerHTML = `${currentWalletTotal} <span style="font-size:16px;">點</span>`;
      document.getElementById("walletA").textContent = Number(data.wallet.classA) || 0;
      document.getElementById("walletB").textContent = Number(data.wallet.classB) || 0;
      document.getElementById("walletC").textContent = Number(data.wallet.classC) || 0;

      const expDiv = document.getElementById("walletCExpiry");
      if (expDiv) {
        if ((Number(data.wallet.classC) || 0) > 0 && data.wallet.expiryC) {
          expDiv.textContent = `⚠️ C類點數將於 ${data.wallet.expiryC} 到期`;
          expDiv.classList.remove("hidden");
        } else {
          expDiv.classList.add("hidden");
        }
      }

      let passHtml = "";
      if (data.passbook && data.passbook.length > 0) {
        data.passbook.forEach(tx => {
          const amtStr = String(tx.amount || "0");
          const amtColor = amtStr.startsWith("-") ? "#d9534f" : "#4CAF50";
          passHtml += `
            <div class="passbook-item">
              <div style="display:flex; justify-content:space-between; margin-bottom:5px;">
                <strong>${window.escapeHtml(tx.date || "")}</strong>
                <strong style="color:${amtColor};">${window.escapeHtml(amtStr)} 點</strong>
              </div>
              <div style="font-size:13px; color:var(--text-main);">${window.escapeHtml(tx.type || "")}</div>
              <div style="font-size:12px; color:var(--text-muted); margin-top:3px;">${window.escapeHtml(tx.remarks || "")}</div>
              <div style="font-size:12px; color:var(--text-muted); text-align:right;">結餘: ${window.escapeHtml(tx.balance || "0")} 點</div>
            </div>
          `;
        });
      } else {
        passHtml = "<p style='color: var(--text-muted); font-size: 14px;'>目前無交易明細。</p>";
      }
      if (passbookEl) passbookEl.innerHTML = passHtml;
    } else if (passbookEl) {
      passbookEl.innerHTML = `<p style='color:red;'>讀取失敗：${window.escapeHtml((data && data.message) || "請重試")}</p>`;
    }
  } catch (e) {
    if (passbookEl) passbookEl.innerHTML = "<p style='color:red;'>網路連線異常，請重試。</p>";
  }
};

window.handleRemoteSignToken = async function(token) {
  Swal.fire({ title: "載入授權資料中...", allowOutsideClick: false, didOpen: () => Swal.showLoading() });

  try {
    const data = await window.frontApiFetch("getRemoteSignTokenData", { token: token });
    if (data && data.status === "success") {
      if (data.payerId && window.currentJwId && data.payerId !== window.currentJwId) {
        Swal.fire("權限錯誤", "您的身分與此授權連結指定的付款人不符。", "error");
        return;
      }
      Swal.close();
      document.getElementById("rsConsumer").textContent = data.consumerName || "顧客";
      document.getElementById("rsItem").textContent = data.item || "調理課程";
      document.getElementById("rsPoints").textContent = Number(data.points) || 0;

      fetchWalletAndOpenModal(Number(data.points) || 0);
    } else {
      Swal.fire("失效", (data && data.message) || "授權連結無效或已過期。", "error").then(() => {
        window.location.href = "index.html";
      });
    }
  } catch (e) {
    Swal.fire("錯誤", "連線異常，請稍後再試。", "error");
  }
};

async function fetchWalletAndOpenModal(deductPoints) {
  try {
    const data = await window.frontApiFetch("getWalletDashboardData", {});
    if (data && data.status === "success" && data.wallet) {
      currentWalletTotal = Number(data.wallet.total) || 0;
      const remain = currentWalletTotal - deductPoints;
      document.getElementById("rsRemain").textContent = remain;
      if (remain < 0) {
        Swal.fire("餘額不足", `您的錢包可用餘額 (${currentWalletTotal}點) 不足扣款 (${deductPoints}點)，無法完成授權。`, "warning")
          .then(() => { window.location.href = "index.html"; });
        return;
      }
      openRemoteSignModal();
    } else {
      Swal.fire("錯誤", "無法取得錢包餘額，請稍後再試。", "error");
    }
  } catch (e) {
    Swal.fire("錯誤", "網路連線異常。", "error");
  }
}

function openRemoteSignModal() {
  document.getElementById("remoteSignModal").style.display = "flex";
  document.body.style.overflow = "hidden";

  setTimeout(() => {
    const canvas = document.getElementById("remoteSignaturePad");
    const wrapper = canvas.parentElement;
    const ctx = canvas.getContext("2d");
    const rect = wrapper.getBoundingClientRect();

    canvas.width = rect.width;
    canvas.height = rect.height;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#000";

    let isDrawing = false;
    const getPos = (e) => {
      const r = canvas.getBoundingClientRect();
      const scaleX = canvas.width / r.width;
      const scaleY = canvas.height / r.height;
      if (e.touches && e.touches.length > 0) {
        return { x: (e.touches[0].clientX - r.left) * scaleX, y: (e.touches[0].clientY - r.top) * scaleY };
      }
      return { x: (e.clientX - r.left) * scaleX, y: (e.clientY - r.top) * scaleY };
    };
    const start = (e) => { e.preventDefault(); isDrawing = true; const p = getPos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
    const draw = (e) => { e.preventDefault(); if (!isDrawing) return; const p = getPos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); };
    const stop = () => { isDrawing = false; ctx.closePath(); };

    canvas.addEventListener("mousedown", start);
    canvas.addEventListener("mousemove", draw);
    canvas.addEventListener("mouseup", stop);
    canvas.addEventListener("mouseout", stop);
    canvas.addEventListener("touchstart", start, { passive: false });
    canvas.addEventListener("touchmove", draw, { passive: false });
    canvas.addEventListener("touchend", stop);

    remoteSignPad = { canvas, ctx };
  }, 100);
}

window.clearRemoteSignature = function() {
  if (remoteSignPad) {
    remoteSignPad.ctx.clearRect(0, 0, remoteSignPad.canvas.width, remoteSignPad.canvas.height);
  }
};

window.closeAndSaveRemoteSign = async function() {
  if (!remoteSignPad) return;
  const blank = document.createElement("canvas");
  blank.width = remoteSignPad.canvas.width;
  blank.height = remoteSignPad.canvas.height;
  if (remoteSignPad.canvas.toDataURL() === blank.toDataURL()) {
    Swal.fire("提示", "請在上方空白處簽名以完成授權！", "warning");
    return;
  }

  Swal.fire({ title: "授權處理中...", text: "正在傳送憑證並扣除點數", allowOutsideClick: false, didOpen: () => Swal.showLoading() });

  const base64Image = remoteSignPad.canvas.toDataURL("image/jpeg", 0.7);

  try {
    const data = await window.frontApiFetch("submitRemoteSignature", {
      token: window.remoteToken,
      base64Image: base64Image
    });
    if (data && data.status === "success") {
      document.getElementById("remoteSignModal").style.display = "none";
      document.body.style.overflow = "auto";
      Swal.fire("授權成功", "已完成扣款！將返回主系統。", "success").then(() => {
        window.location.href = "index.html";
      });
    } else {
      Swal.fire("錯誤", (data && data.message) || "授權失敗", "error");
    }
  } catch (e) {
    Swal.fire("錯誤", "網路異常，請稍後再試。", "error");
  }
};
