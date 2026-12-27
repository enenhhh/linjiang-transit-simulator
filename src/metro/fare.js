export function fareYuan(km) { if (km <= 6) return 2; if (km <= 12) return 3; if (km <= 22) return 4; if (km <= 32) return 5; return 5 + Math.ceil((km - 32) / 20); }
