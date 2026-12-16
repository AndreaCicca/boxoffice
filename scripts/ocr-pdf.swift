import Foundation
import PDFKit
import Vision
import AppKit

struct OcrBox: Encodable {
  let x: Double
  let y: Double
  let w: Double
  let h: Double
  let text: String
}

guard CommandLine.arguments.count >= 2 else {
  fputs("Usage: swift scripts/ocr-pdf.swift <pdf-path>\n", stderr)
  exit(1)
}

let pdfPath = CommandLine.arguments[1]
let url = URL(fileURLWithPath: pdfPath)
guard let doc = PDFDocument(url: url), let page = doc.page(at: 0) else {
  fputs("Cannot open PDF: \(pdfPath)\n", stderr)
  exit(2)
}

let mediaBox = page.bounds(for: .mediaBox)
let fullW = Int(ceil(mediaBox.width))
let fullH = Int(ceil(mediaBox.height))

let colorSpace = CGColorSpaceCreateDeviceRGB()
guard let ctx = CGContext(
  data: nil,
  width: fullW,
  height: fullH,
  bitsPerComponent: 8,
  bytesPerRow: 0,
  space: colorSpace,
  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
) else {
  fputs("Failed to allocate CGContext\n", stderr)
  exit(3)
}

ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
ctx.fill(CGRect(x: 0, y: 0, width: fullW, height: fullH))
page.draw(with: .mediaBox, to: ctx)

guard let fullCg = ctx.makeImage() else {
  fputs("Failed to create CGImage\n", stderr)
  exit(4)
}

func recognizeRegion(x0: Double, y0: Double, x1: Double, y1: Double, scale: Double = 1.6) throws -> [OcrBox] {
  let pxX = max(0, Int(floor(x0 * Double(fullW))))
  let pxW = min(fullW - pxX, Int(ceil((x1 - x0) * Double(fullW))))
  let pxTopY = max(0, Int(floor((1.0 - y1) * Double(fullH))))
  let pxH = min(fullH - pxTopY, Int(ceil((y1 - y0) * Double(fullH))))
  guard pxW > 4, pxH > 4,
        let cropped = fullCg.cropping(to: CGRect(x: pxX, y: pxTopY, width: pxW, height: pxH)) else {
    return []
  }

  var targetCg = cropped
  if scale > 1.05 {
    let sw = Int(Double(pxW) * scale)
    let sh = Int(Double(pxH) * scale)
    if let sctx = CGContext(
      data: nil,
      width: sw,
      height: sh,
      bitsPerComponent: 8,
      bytesPerRow: 0,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) {
      sctx.interpolationQuality = .high
      sctx.draw(cropped, in: CGRect(x: 0, y: 0, width: sw, height: sh))
      if let scaled = sctx.makeImage() {
        targetCg = scaled
      }
    }
  }

  let req = VNRecognizeTextRequest()
  req.recognitionLevel = .accurate
  req.usesLanguageCorrection = false
  req.minimumTextHeight = 0.01

  let handler = VNImageRequestHandler(cgImage: targetCg, options: [:])
  try handler.perform([req])

  let regionW = Double(pxW) / Double(fullW)
  let regionH = Double(pxH) / Double(fullH)
  let regionX0 = Double(pxX) / Double(fullW)
  let regionY0 = 1.0 - Double(pxTopY + pxH) / Double(fullH)

  var results: [OcrBox] = []
  for obs in req.results ?? [] {
    guard let candidate = obs.topCandidates(1).first else { continue }
    let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { continue }
    let b = obs.boundingBox
    let gx = regionX0 + Double(b.origin.x) * regionW
    let gy = regionY0 + Double(b.origin.y) * regionH
    let gw = Double(b.size.width) * regionW
    let gh = Double(b.size.height) * regionH
    results.append(OcrBox(x: gx, y: gy, w: gw, h: gh, text: text))
  }
  return results
}

var collected: [OcrBox] = []

// 1. Header zone (date range + column headers)
let headerBoxes = try recognizeRegion(x0: 0.02, y0: 0.80, x1: 0.98, y1: 0.99, scale: 1.5)

// Detect exact y of the bottom subheader line ("Film Title" / "Box Office" / "Admissions")
var tableTopY = 0.845
if let filmHeader = headerBoxes.first(where: { $0.text.lowercased().contains("film title") }) {
  tableTopY = filmHeader.y - 0.008
}

// Only keep header boxes strictly above tableTopY so row 1 is never merged with Distrib.
collected.append(contentsOf: headerBoxes.filter { ($0.y + $0.h / 2.0) >= tableTopY })

// 2. Non-slicing column-aligned bands across overlapping horizontal strips down to y=0.002
let yBands: [(Double, Double)] = [
  (max(0.002, tableTopY - 0.19), tableTopY),
  (max(0.002, tableTopY - 0.37), max(0.02, tableTopY - 0.17)),
  (max(0.002, tableTopY - 0.55), max(0.02, tableTopY - 0.35)),
  (max(0.002, tableTopY - 0.73), max(0.02, tableTopY - 0.53)),
  (0.002, max(0.04, tableTopY - 0.71))
]

// Exact vertical column boundaries that never slice through numbers or separate columns
let xBands: [(Double, Double)] = [
  (0.032, 0.100), // # + Last Week End
  (0.100, 0.233), // Film Title (isolated from Distrib.)
  (0.234, 0.365), // Distrib. + Nat. + Weeks In Release
  (0.365, 0.511), // This Week End + % Change
  (0.511, 0.675), // CINEMAS (This Week, Avg, Last Week, Change)
  (0.675, 0.786), // Last Week End
  (0.786, 0.985)  // TOTALS To DATE + Release Date
]

for (y0, y1) in yBands {
  if y1 <= y0 + 0.01 { continue }
  for (x0, x1) in xBands {
    collected.append(contentsOf: try recognizeRegion(x0: x0, y0: y0, x1: x1, y1: y1, scale: 1.8))
  }
}

// Deduplicate overlapping y-band hits
var deduped: [OcrBox] = []
for item in collected {
  let cx = item.x + item.w / 2.0
  let cy = item.y + item.h / 2.0
  let duplicateIdx = deduped.firstIndex { existing in
    let ex = existing.x + existing.w / 2.0
    let ey = existing.y + existing.h / 2.0
    return abs(cx - ex) < 0.015 && abs(cy - ey) < 0.0055
  }
  if let idx = duplicateIdx {
    if item.text.count > deduped[idx].text.count {
      deduped[idx] = item
    }
  } else {
    deduped.append(item)
  }
}

let encoder = JSONEncoder()
let data = try encoder.encode(deduped)
if let jsonStr = String(data: data, encoding: .utf8) {
  print(jsonStr)
}
