/* Round 3 Module — Clean Placeholder (Stage 4 in PLAN.md) */
(function (global) {
  'use strict';

  if (!global.OlympiaCore) return;

  global.OlympiaCore.registerModule('round3', {
    initStage: function (container) {
      container.innerHTML =
        '<div class="placeholder-stage">' +
          '<div class="placeholder-box">' +
            '<span class="placeholder-tag">PHẦN THI 03</span>' +
            '<h2>PHẦN 3</h2>' +
            '<p>Khu vực trình chiếu dành riêng cho Phần 3 (chờ cập nhật ở Giai đoạn 4).</p>' +
          '</div>' +
        '</div>';
    },

    initControl: function (container) {
      container.innerHTML =
        '<div class="placeholder-control-card">' +
          '<div class="standby-control-badge">PHẦN 3 • PLACEHOLDER</div>' +
          '<h2>Module Phần 3 (Chưa kích hoạt nội dung)</h2>' +
          '<p>Đúng theo <code>PLAN.md</code>, module Phần 3 được giữ sạch ở trạng thái chờ cho Giai đoạn 4. Hệ thống chuyển cảnh hai màn hình đã sẵn sàng hoạt động.</p>' +
        '</div>';
    }
  });
})(window);
