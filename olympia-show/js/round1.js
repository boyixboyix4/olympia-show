/* Round 1 Module — Clean Placeholder (Stage 3 in PLAN.md) */
(function (global) {
  'use strict';

  if (!global.OlympiaCore) return;

  global.OlympiaCore.registerModule('round1', {
    initStage: function (container) {
      container.innerHTML =
        '<div class="placeholder-stage">' +
          '<div class="placeholder-box">' +
            '<span class="placeholder-tag">PHẦN THI 01</span>' +
            '<h2>PHẦN 1</h2>' +
            '<p>Khu vực trình chiếu dành riêng cho Phần 1 (chờ cập nhật ở Giai đoạn 3).</p>' +
          '</div>' +
        '</div>';
    },

    initControl: function (container) {
      container.innerHTML =
        '<div class="placeholder-control-card">' +
          '<div class="standby-control-badge">PHẦN 1 • PLACEHOLDER</div>' +
          '<h2>Module Phần 1 (Chưa kích hoạt nội dung)</h2>' +
          '<p>Đúng theo <code>PLAN.md</code>, module Phần 1 được giữ sạch ở trạng thái chờ cho Giai đoạn 3. Hệ thống chuyển cảnh hai màn hình đã sẵn sàng hoạt động.</p>' +
        '</div>';
    }
  });
})(window);
