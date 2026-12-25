import { useState, type FormEvent } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Loader2,
  MapPin,
  SlidersHorizontal,
  Sparkles,
  Star,
} from "lucide-react"

import {
  aiApi,
  ApiError,
  type AdvancedPreferencesPayload,
  type AnalyzeTripResponse,
  type FilteredLocationItem,
} from "@/lib/api"

const INTEREST_OPTIONS = [
  "Di tích lịch sử",
  "Thiên nhiên",
  "Ẩm thực địa phương",
  "Cà phê",
  "Chụp ảnh",
  "Nghỉ dưỡng",
  "Biển",
  "Bảo tàng",
  "Chùa / tâm linh",
  "Hoạt động buổi tối",
  "Ăn chay",
  "Mua sắm",
]

const GROUP_OPTIONS = [
  { value: "", label: "Không chỉ định" },
  { value: "solo", label: "Đi một mình (Solo)" },
  { value: "couples", label: "Cặp đôi" },
  { value: "families", label: "Gia đình" },
  { value: "friends", label: "Nhóm bạn" },
  { value: "seniors", label: "Người lớn tuổi" },
  { value: "youth", label: "Thanh niên / Gen Z" },
  { value: "groups", label: "Đoàn đông" },
]

const INDOOR_OUTDOOR_OPTIONS = [
  { value: "", label: "Không có ưu tiên" },
  { value: "indoor", label: "Trong nhà" },
  { value: "outdoor", label: "Ngoài trời" },
  { value: "mixed", label: "Cả hai" },
] as const

const CROWD_OPTIONS = [
  { value: "", label: "Không có ưu tiên" },
  { value: "low", label: "Yên tĩnh, ít người" },
  { value: "high", label: "Đông vui, nhộn nhịp" },
] as const

const PACE_OPTIONS = [
  {
    value: "relaxed",
    label: "Thư giãn",
    desc: "Ít địa điểm, nhiều thời gian nghỉ",
  },
  {
    value: "balanced",
    label: "Cân bằng",
    desc: "Kết hợp tham quan và nghỉ ngơi",
  },
  {
    value: "explore",
    label: "Khám phá",
    desc: "Tham quan nhiều địa điểm trong ngày",
  },
] as const

function matchBadge(type: FilteredLocationItem["match_type"]) {
  if (type === "must_visit") {
    return <span className="pill pill-coral">Bắt buộc</span>
  }
  if (type === "preferred") {
    return <span className="pill pill-amber">Ưu tiên</span>
  }
  return <span className="pill pill-blue">Đề xuất</span>
}

function formatPrice(level: string | null) {
  switch (level) {
    case "free":
      return "Miễn phí"
    case "budget":
      return "Tiết kiệm"
    case "moderate":
      return "Trung bình"
    case "upscale":
      return "Cao cấp"
    default:
      return "Chưa rõ"
  }
}

export function AiPlannerView() {
  const [prompt, setPrompt] = useState(
    "Tôi muốn đi Huế 3 ngày cùng gia đình có người lớn tuổi, thích tham quan di tích lịch sử, ăn ngon tiết kiệm. Bắt buộc phải đi Đại Nội Huế và Chùa Thiên Mụ, nếu tiện thì ghé Vỹ Dạ Xưa uống cà phê.",
  )
  const [city, setCity] = useState("Huế")
  const [durationDays, setDurationDays] = useState("3")
  const [budget, setBudget] = useState("5000000")
  const [currency, setCurrency] = useState("VND")
  const [travelersGroup, setTravelersGroup] = useState("families")
  const [interests, setInterests] = useState<string[]>([
    "Di tích lịch sử",
    "Ẩm thực địa phương",
  ])

  // Expandable advanced soft preferences
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [indoorOutdoor, setIndoorOutdoor] = useState<"" | "indoor" | "outdoor" | "mixed">("")
  const [crowdLevel, setCrowdLevel] = useState<"" | "low" | "high">("")
  const [travelPace, setTravelPace] = useState<"" | "relaxed" | "balanced" | "explore">("")
  const [lowWalking, setLowWalking] = useState(false)
  const [familyFriendly, setFamilyFriendly] = useState(false)
  const [lowWeatherDependency, setLowWeatherDependency] = useState(false)
  const [preferFreeOrBudget, setPreferFreeOrBudget] = useState(false)

  const [showRawJson, setShowRawJson] = useState(false)
  const [result, setResult] = useState<AnalyzeTripResponse | null>(null)

  const { data: status } = useQuery({
    queryKey: ["ai", "status"],
    queryFn: aiApi.getStatus,
    staleTime: 60_000,
  })

  const { data: cities = [] } = useQuery({
    queryKey: ["ai", "cities"],
    queryFn: aiApi.getCities,
    staleTime: 300_000,
  })

  const analyzeMutation = useMutation({
    mutationFn: aiApi.analyzeTrip,
    onSuccess: (data) => {
      setResult(data)
    },
  })

  const toggleInterest = (item: string) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    )
  }

  const activeAdvancedCount = [
    indoorOutdoor,
    crowdLevel,
    travelPace,
    lowWalking,
    familyFriendly,
    lowWeatherDependency,
    preferFreeOrBudget,
  ].filter(Boolean).length

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!prompt.trim()) return

    const advanced_preferences: AdvancedPreferencesPayload = {
      indoor_outdoor: indoorOutdoor || null,
      crowd_level: crowdLevel || null,
      travel_pace: travelPace || null,
      low_walking: lowWalking,
      family_friendly: familyFriendly,
      low_weather_dependency: lowWeatherDependency,
      prefer_free_or_budget: preferFreeOrBudget,
    }

    analyzeMutation.mutate({
      prompt: prompt.trim(),
      city: city || null,
      duration_days: durationDays ? Number(durationDays) : null,
      budget: budget ? Number(budget) : null,
      currency,
      travelers_group: travelersGroup || null,
      interests,
      advanced_preferences,
    })
  }

  const errorMessage =
    analyzeMutation.error instanceof ApiError
      ? analyzeMutation.error.message
      : analyzeMutation.error
        ? "Không thể phân tích yêu cầu lúc này. Vui lòng thử lại."
        : null

  return (
    <div className="stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">AI ASSISTANT · REQUIREMENT ANALYSIS</span>
          <h1>Phân tích yêu cầu chuyến đi</h1>
          <p>
            Phân tách rõ <strong>Điều kiện bắt buộc</strong> và{" "}
            <strong>Điều kiện ưu tiên</strong>. Gemini chuẩn hóa yêu cầu thành
            JSON, sau đó Python chấm điểm và sắp xếp địa điểm từ dữ liệu thành
            phố.
          </p>
        </div>
        <span className="pill pill-blue">
          <Sparkles size={13} /> Gemini{" "}
          {status?.model || "gemini-flash-lite-latest"}
        </span>
      </div>

      {status && !status.configured && (
        <div className="safeguard warning" role="status" style={{ margin: 0 }}>
          <Info size={18} />
          <div>
            <strong>Chưa cấu hình Gemini API Key</strong>
            <p>{status.message}</p>
          </div>
        </div>
      )}

      <div className="two-col" style={{ alignItems: "start" }}>
        <form className="surface stack" onSubmit={handleSubmit}>
          <div className="section-title" style={{ marginBottom: 0 }}>
            <h2>Thông tin chuyến đi</h2>
            <span className="pill pill-neutral">Bước 1 / 2</span>
          </div>

          <label>
            Mô tả mong muốn của bạn (Prompt)
            <textarea
              rows={4}
              required
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ví dụ: Đi Huế 3 ngày với gia đình. Bắt buộc đi Đại Nội Huế vào ngày 1, nếu tiện thì ghé Lăng Khải Định..."
            />
            <small className="muted" style={{ display: "block", marginTop: 4 }}>
              Các địa điểm hoặc thời gian bắt buộc ghi rõ trong prompt (vd:
              &ldquo;bắt buộc&rdquo;, &ldquo;phải đi&rdquo;) sẽ được giữ lại
              trong <code>hard_constraints</code>.
            </small>
          </label>

          <div className="form-two" style={{ marginBottom: 0 }}>
            <label>
              Thành phố
              <select value={city} onChange={(e) => setCity(e.target.value)}>
                {(cities.length > 0
                  ? cities
                  : [
                      { city: "Huế", city_slug: "hue", data_file: "Hue.json" },
                      {
                        city: "Đà Lạt",
                        city_slug: "dalat",
                        data_file: "DaLat.json",
                      },
                      {
                        city: "Hà Nội",
                        city_slug: "hanoi",
                        data_file: "HaNoi.json",
                      },
                      {
                        city: "Nha Trang",
                        city_slug: "nhatrang",
                        data_file: "NhaTrang.json",
                      },
                      {
                        city: "Vũng Tàu",
                        city_slug: "vungtau",
                        data_file: "VungTau.json",
                      },
                    ]
                ).map((c) => (
                  <option key={c.city_slug} value={c.city}>
                    {c.city}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Số ngày
              <input
                type="number"
                min={1}
                max={30}
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                placeholder="3"
              />
            </label>
          </div>

          <div className="form-two" style={{ marginBottom: 0 }}>
            <label>
              Ngân sách dự kiến
              <input
                type="number"
                min={0}
                step={100000}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                placeholder="5000000"
              />
            </label>

            <label>
              Đơn vị tiền tệ
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="VND">VND</option>
                <option value="USD">USD</option>
              </select>
            </label>
          </div>

          <label>
            Nhóm đi cùng
            <select
              value={travelersGroup}
              onChange={(e) => setTravelersGroup(e.target.value)}
            >
              {GROUP_OPTIONS.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>

          <div>
            <label style={{ marginBottom: 8 }}>
              Sở thích ưu tiên{" "}
              <span className="pill pill-neutral" style={{ marginLeft: 6 }}>
                Ưu tiên, không bắt buộc
              </span>
            </label>
            <div className="focus-tags" style={{ margin: 0 }}>
              {INTEREST_OPTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={interests.includes(item) ? "selected" : ""}
                  onClick={() => toggleInterest(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          {/* Expandable Advanced Preferences */}
          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: 10,
              background: "var(--ice)",
              overflow: "hidden",
            }}
          >
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              aria-expanded={showAdvanced}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "13px 16px",
                textAlign: "left",
                color: "var(--ocean)",
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <SlidersHorizontal size={16} />
                Prompt nâng cao – Tùy chỉnh sở thích
                {activeAdvancedCount > 0 && (
                  <span className="pill pill-blue">
                    {activeAdvancedCount} đang chọn
                  </span>
                )}
              </span>
              {showAdvanced ? (
                <ChevronUp size={16} />
              ) : (
                <ChevronDown size={16} />
              )}
            </button>

            {showAdvanced && (
              <div
                className="stack"
                style={{
                  padding: "0 16px 16px",
                  gap: 16,
                  borderTop: "1px solid #cce8f7",
                  background: "var(--white)",
                }}
              >
                <p className="muted" style={{ marginTop: 12 }}>
                  Tất cả lựa chọn dưới đây đều là{" "}
                  <strong>Ưu tiên, không bắt buộc</strong>. Hệ thống chỉ dùng
                  chúng để ưu tiên xếp hạng địa điểm, không loại bỏ cứng các lựa
                  chọn phù hợp tổng thể.
                </p>

                <div>
                  <label style={{ marginBottom: 8 }}>
                    Kiểu địa điểm ưu tiên{" "}
                    <span className="pill pill-amber" style={{ marginLeft: 6 }}>
                      Ưu tiên, không bắt buộc
                    </span>
                  </label>
                  <div className="focus-tags" style={{ margin: 0 }}>
                    {INDOOR_OUTDOOR_OPTIONS.map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        className={indoorOutdoor === opt.value ? "selected" : ""}
                        onClick={() => setIndoorOutdoor(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ marginBottom: 8 }}>
                    Không gian mong muốn{" "}
                    <span className="pill pill-amber" style={{ marginLeft: 6 }}>
                      Ưu tiên, không bắt buộc
                    </span>
                  </label>
                  <div className="focus-tags" style={{ margin: 0 }}>
                    {CROWD_OPTIONS.map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        className={crowdLevel === opt.value ? "selected" : ""}
                        onClick={() => setCrowdLevel(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ marginBottom: 8 }}>
                    Cường độ chuyến đi{" "}
                    <span className="pill pill-amber" style={{ marginLeft: 6 }}>
                      Ưu tiên, không bắt buộc
                    </span>
                  </label>
                  <div className="stack" style={{ gap: 8 }}>
                    {PACE_OPTIONS.map((opt) => (
                      <label
                        key={opt.value}
                        className={`choice-card ${travelPace === opt.value ? "chosen" : ""}`}
                        style={{ margin: 0, padding: "11px 13px" }}
                      >
                        <input
                          type="radio"
                          name="travel_pace"
                          checked={travelPace === opt.value}
                          onChange={() =>
                            setTravelPace(
                              travelPace === opt.value ? "" : opt.value,
                            )
                          }
                        />
                        <div>
                          <strong>{opt.label}</strong>
                          <small>{opt.desc}</small>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ marginBottom: 8 }}>
                    Các ưu tiên khác{" "}
                    <span className="pill pill-amber" style={{ marginLeft: 6 }}>
                      Ưu tiên, không bắt buộc
                    </span>
                  </label>
                  <div className="stack" style={{ gap: 8 }}>
                    <label className="checkbox-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={lowWalking}
                        onChange={(e) => setLowWalking(e.target.checked)}
                      />
                      <span>Hạn chế đi bộ nhiều</span>
                    </label>
                    <label className="checkbox-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={familyFriendly}
                        onChange={(e) => setFamilyFriendly(e.target.checked)}
                      />
                      <span>Phù hợp với trẻ em</span>
                    </label>
                    <label className="checkbox-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={lowWeatherDependency}
                        onChange={(e) =>
                          setLowWeatherDependency(e.target.checked)
                        }
                      />
                      <span>Ít phụ thuộc thời tiết</span>
                    </label>
                    <label className="checkbox-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={preferFreeOrBudget}
                        onChange={(e) =>
                          setPreferFreeOrBudget(e.target.checked)
                        }
                      />
                      <span>Ưu tiên địa điểm miễn phí hoặc giá rẻ</span>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          {errorMessage && (
            <div
              className="auth-error"
              role="alert"
              style={{ display: "flex", gap: 8, alignItems: "flex-start" }}
            >
              <AlertCircle size={16} style={{ marginTop: 2 }} />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            className="btn btn-primary"
            type="submit"
            disabled={analyzeMutation.isPending || !prompt.trim()}
            style={{ width: "100%", minHeight: 42 }}
          >
            {analyzeMutation.isPending ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Đang phân tích với Gemini &amp; chấm điểm địa điểm...
              </>
            ) : (
              <>
                <Sparkles size={16} />
                Phân tích &amp; lọc địa điểm
              </>
            )}
          </button>
        </form>

        <div className="stack">
          {!result && !analyzeMutation.isPending && (
            <div
              className="surface empty-state"
              style={{ padding: "56px 24px" }}
            >
              <Sparkles size={28} />
              <h3>Chưa có kết quả phân tích</h3>
              <p>
                Nhập yêu cầu chuyến đi ở bên trái và nhấn{" "}
                <strong>Phân tích &amp; lọc địa điểm</strong> để xem JSON tách
                biệt <code>hard_constraints</code> và <code>preferences</code>{" "}
                cùng danh sách địa điểm gợi ý.
              </p>
            </div>
          )}

          {result && (
            <div className="surface stack">
              <div className="section-title" style={{ marginBottom: 0 }}>
                <div>
                  <span className="eyebrow">GEMINI PARSED REQUIREMENTS</span>
                  <h2 style={{ marginTop: 4 }}>Kết quả phân tích JSON</h2>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowRawJson((prev) => !prev)}
                >
                  {showRawJson ? "Xem tóm tắt" : "Xem JSON gốc"}
                </button>
              </div>

              {result.unmet_hard_constraints.length > 0 && (
                <div
                  className="safeguard warning"
                  role="alert"
                  style={{ margin: 0 }}
                >
                  <AlertTriangle size={18} />
                  <div>
                    <strong>Điều kiện bắt buộc chưa thể đáp ứng</strong>
                    {result.unmet_hard_constraints.map((msg) => (
                      <p key={msg}>{msg}</p>
                    ))}
                  </div>
                </div>
              )}

              {showRawJson ? (
                <pre
                  style={{
                    background: "var(--canvas)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: 14,
                    fontSize: 12,
                    overflowX: "auto",
                    maxHeight: 420,
                    margin: 0,
                  }}
                >
                  {JSON.stringify(result.parsed, null, 2)}
                </pre>
              ) : (
                <div className="stack" style={{ gap: 14 }}>
                  <div className="form-two" style={{ marginBottom: 0 }}>
                    <div className="info-banner">
                      <strong>Thành phố / Thời lượng</strong>
                      <p>
                        {result.parsed.trip_info.city || result.city} ·{" "}
                        {result.parsed.trip_info.duration_days ?? "?"} ngày
                        {result.parsed.trip_info.travel_pace
                          ? ` · ${result.parsed.trip_info.travel_pace}`
                          : ""}
                      </p>
                    </div>
                    <div className="info-banner">
                      <strong>Ngân sách / Nhóm</strong>
                      <p>
                        {result.parsed.trip_info.budget != null
                          ? `${result.parsed.trip_info.budget.toLocaleString("vi-VN")} ${result.parsed.trip_info.currency}`
                          : "Chưa rõ"}{" "}
                        · {result.parsed.trip_info.travelers_group || "Chưa rõ"}
                      </p>
                    </div>
                  </div>

                  {/* A. Hard Constraints */}
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 9,
                      border: "1px solid #fed7aa",
                      background: "#fffaf6",
                    }}
                  >
                    <strong style={{ fontSize: 12, color: "var(--terracotta)" }}>
                      A. Điều kiện bắt buộc (hard_constraints)
                    </strong>
                    <div className="focus-tags" style={{ margin: "8px 0 0" }}>
                      {result.parsed.hard_constraints.must_visit.map((p) => (
                        <span key={p} className="pill pill-coral">
                          Bắt buộc: {p}
                        </span>
                      ))}
                      {result.parsed.hard_constraints.must_visit_schedule.map(
                        (s) => (
                          <span key={s} className="pill pill-coral">
                            Lịch: {s}
                          </span>
                        ),
                      )}
                      {result.parsed.hard_constraints.avoid_categories.map(
                        (c) => (
                          <span key={c} className="pill pill-coral">
                            Loại trừ: {c}
                          </span>
                        ),
                      )}
                      {result.parsed.hard_constraints.must_visit.length === 0 &&
                        result.parsed.hard_constraints.must_visit_schedule
                          .length === 0 &&
                        result.parsed.hard_constraints.avoid_categories
                          .length === 0 && (
                          <span className="muted">
                            Không có điều kiện bắt buộc
                          </span>
                        )}
                    </div>
                  </div>

                  {/* B. Soft Preferences */}
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 9,
                      border: "1px solid #bae6fd",
                      background: "var(--ice)",
                    }}
                  >
                    <strong style={{ fontSize: 12, color: "var(--cerulean)" }}>
                      B. Điều kiện ưu tiên (preferences — không bắt buộc)
                    </strong>
                    <div className="focus-tags" style={{ margin: "8px 0 0" }}>
                      {result.parsed.preferences.preferred_places.map((p) => (
                        <span key={`pref-${p}`} className="pill pill-amber">
                          Ưu tiên: {p}
                        </span>
                      ))}
                      {result.parsed.preferences.indoor_outdoor && (
                        <span className="pill pill-blue">
                          indoor_outdoor:{" "}
                          {result.parsed.preferences.indoor_outdoor}
                        </span>
                      )}
                      {result.parsed.preferences.crowd_level && (
                        <span className="pill pill-blue">
                          crowd_level: {result.parsed.preferences.crowd_level}
                        </span>
                      )}
                      {result.parsed.preferences.travel_pace && (
                        <span className="pill pill-blue">
                          pace: {result.parsed.preferences.travel_pace}
                        </span>
                      )}
                      {result.parsed.preferences.low_walking && (
                        <span className="pill pill-blue">
                          Hạn chế đi bộ nhiều
                        </span>
                      )}
                      {result.parsed.preferences.family_friendly && (
                        <span className="pill pill-blue">
                          Phù hợp trẻ em
                        </span>
                      )}
                      {result.parsed.preferences.low_weather_dependency && (
                        <span className="pill pill-blue">
                          Ít phụ thuộc thời tiết
                        </span>
                      )}
                      {result.parsed.preferences.prefer_free_or_budget && (
                        <span className="pill pill-blue">
                          Ưu tiên miễn phí/giá rẻ
                        </span>
                      )}
                      {result.parsed.preferences.categories.map((c) => (
                        <span key={`cat-${c}`} className="pill pill-neutral">
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>

                  {result.parsed.notes && (
                    <p className="muted" style={{ margin: 0 }}>
                      Ghi chú: {result.parsed.notes}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {result && (
        <section className="surface">
          <div className="section-title">
            <div>
              <span className="eyebrow">
                PYTHON SCORING &amp; FILTER · {result.data_file}
              </span>
              <h2 style={{ marginTop: 4 }}>
                Địa điểm đề xuất ({result.total_matched} /{" "}
                {result.total_available})
              </h2>
            </div>
            <span className="pill pill-blue">
              Xếp theo mức độ ưu tiên (giữ lại lựa chọn mềm)
            </span>
          </div>

          {result.locations.length === 0 ? (
            <p className="muted">
              Không tìm thấy địa điểm nào sau khi áp dụng điều kiện bắt buộc.
            </p>
          ) : (
            <div className="trip-list">
              {result.locations.map((loc) => (
                <article
                  key={loc.id}
                  className="trip-row"
                  style={{ alignItems: "flex-start" }}
                >
                  <div className="trip-info">
                    <div>
                      <strong className="trip-title">{loc.name}</strong>
                      {matchBadge(loc.match_type)}
                      {loc.score > 0 && loc.match_type !== "must_visit" && (
                        <span className="pill pill-neutral">
                          Điểm: {loc.score}
                        </span>
                      )}
                      {loc.category && (
                        <span className="pill pill-neutral">
                          {loc.category}
                        </span>
                      )}
                      <span className="pill pill-neutral">
                        {formatPrice(loc.price_level)}
                      </span>
                    </div>

                    <p style={{ marginTop: 8 }}>
                      <code
                        style={{
                          fontSize: 11,
                          background: "var(--canvas)",
                          padding: "2px 6px",
                          borderRadius: 4,
                        }}
                      >
                        {loc.id}
                      </code>
                      {loc.rating != null && (
                        <span>
                          · <Star size={12} style={{ display: "inline" }} />{" "}
                          {loc.rating}
                        </span>
                      )}
                      {loc.estimated_visit_duration?.recommended_minutes !=
                        null && (
                        <span>
                          · <Clock size={12} style={{ display: "inline" }} />{" "}
                          {loc.estimated_visit_duration.recommended_minutes}{" "}
                          phút
                        </span>
                      )}
                      {loc.latitude != null && loc.longitude != null && (
                        <span>
                          · <MapPin size={12} style={{ display: "inline" }} />{" "}
                          {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                        </span>
                      )}
                    </p>

                    {loc.description && (
                      <p style={{ color: "var(--text)", marginTop: 6 }}>
                        {loc.description}
                      </p>
                    )}

                    {loc.opening_hours && loc.opening_hours.length > 0 && (
                      <small
                        className="muted"
                        style={{ display: "block", marginTop: 4 }}
                      >
                        Giờ mở cửa: {loc.opening_hours.join(" | ")}
                      </small>
                    )}

                    {loc.match_reasons.length > 0 && (
                      <div className="focus-tags" style={{ margin: "8px 0 0" }}>
                        {loc.match_reasons.map((reason) => (
                          <span key={reason} className="pill pill-blue">
                            {reason}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
