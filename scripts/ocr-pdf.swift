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

struct RawRow: Encodable {
  let cy: Double
  let pos: String
  let prevPos: String
  let titolo: String
  let distNat: String
  let weeksLabel: String
  let colA: String
  let colB: String
  let pctChange: String
  let cinemas: String
  let avgPerCinema: String
  let prevCinemas: String
  let cinemaDelta: String
  let prevColA: String
  let prevColB: String
  let allColA: String
  let allColB: String
  let releaseDate: String
}

struct OcrDocument: Encodable {
  let header: [OcrBox]
  let rows: [RawRow]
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

@Sendable func makeScaledCrop(x0: Double, y0: Double, x1: Double, y1: Double, scale: Double, padPx: Int = 10) -> (CGImage, Double, Double, Double, Double)? {
  let pxX = max(0, Int(floor(x0 * Double(fullW))))
  let pxW = min(fullW - pxX, Int(ceil((x1 - x0) * Double(fullW))))
  let pxTopY = max(0, Int(floor((1.0 - y1) * Double(fullH))))
  let pxH = min(fullH - pxTopY, Int(ceil((y1 - y0) * Double(fullH))))
  guard pxW > 4, pxH > 4,
        let cropped = fullCg.cropping(to: CGRect(x: pxX, y: pxTopY, width: pxW, height: pxH)) else {
    return nil
  }

  let sw = Int(Double(pxW) * scale)
  let sh = Int(Double(pxH) * scale)
  let totalW = sw + padPx * 2
  let totalH = sh + padPx * 2
  guard let sctx = CGContext(
    data: nil,
    width: totalW,
    height: totalH,
    bitsPerComponent: 8,
    bytesPerRow: 0,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else {
    return nil
  }

  sctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
  sctx.fill(CGRect(x: 0, y: 0, width: totalW, height: totalH))
  sctx.interpolationQuality = .high
  sctx.draw(cropped, in: CGRect(x: padPx, y: padPx, width: sw, height: sh))
  guard let scaled = sctx.makeImage() else { return nil }

  let regionW = Double(pxW) / Double(fullW)
  let regionH = Double(pxH) / Double(fullH)
  let regionX0 = Double(pxX) / Double(fullW)
  let regionY0 = 1.0 - Double(pxTopY + pxH) / Double(fullH)
  return (scaled, regionX0, regionY0, regionW, regionH)
}

func recognizeRegion(x0: Double, y0: Double, x1: Double, y1: Double, scale: Double = 1.8) throws -> [OcrBox] {
  guard let (scaled, regionX0, regionY0, regionW, regionH) = makeScaledCrop(
    x0: x0, y0: y0, x1: x1, y1: y1, scale: scale, padPx: 0
  ) else {
    return []
  }

  let req = VNRecognizeTextRequest()
  req.recognitionLevel = .accurate
  req.usesLanguageCorrection = false
  req.minimumTextHeight = 0.01

  let handler = VNImageRequestHandler(cgImage: scaled, options: [:])
  try handler.perform([req])

  var results: [OcrBox] = []
  for obs in req.results ?? [] {
    guard let candidate = obs.topCandidates(1).first else { continue }
    let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { continue }
    let b = obs.boundingBox
    results.append(OcrBox(
      x: regionX0 + Double(b.origin.x) * regionW,
      y: regionY0 + Double(b.origin.y) * regionH,
      w: Double(b.size.width) * regionW,
      h: Double(b.size.height) * regionH,
      text: text
    ))
  }
  return results
}

@Sendable func recognizeCell(x0: Double, y0: Double, x1: Double, y1: Double, scale: Double = 2.5) -> String {
  guard let (scaled, _, _, _, _) = makeScaledCrop(
    x0: x0, y0: y0, x1: x1, y1: y1, scale: scale, padPx: 10
  ) else {
    return ""
  }

  let req = VNRecognizeTextRequest()
  req.recognitionLevel = .accurate
  req.usesLanguageCorrection = false
  req.minimumTextHeight = 0.0

  let handler = VNImageRequestHandler(cgImage: scaled, options: [:])
  try? handler.perform([req])
  return (req.results ?? [])
    .compactMap { $0.topCandidates(1).first?.string.trimmingCharacters(in: .whitespacesAndNewlines) }
    .filter { !$0.isEmpty }
    .joined(separator: " ")
}

// Pass 1a: Header zone
let headerAll = try recognizeRegion(x0: 0.02, y0: 0.80, x1: 0.98, y1: 0.99, scale: 1.5)
var tableTopY = 0.845
if let filmHeader = headerAll.first(where: { $0.text.lowercased().contains("film title") }) {
  tableTopY = filmHeader.y - 0.008
}
let headerBoxes = headerAll.filter { ($0.y + $0.h / 2.0) >= tableTopY }

// Pass 1b: Scan Film Title column (0.102..0.233) across 5 strips to discover all 50 row Y centers
let yBands: [(Double, Double)] = [
  (max(0.002, tableTopY - 0.19), tableTopY),
  (max(0.002, tableTopY - 0.37), max(0.02, tableTopY - 0.17)),
  (max(0.002, tableTopY - 0.55), max(0.02, tableTopY - 0.35)),
  (max(0.002, tableTopY - 0.73), max(0.02, tableTopY - 0.53)),
  (0.002, max(0.04, tableTopY - 0.71))
]

var titleHits: [OcrBox] = []
for (y0, y1) in yBands {
  if y1 <= y0 + 0.01 { continue }
  titleHits.append(contentsOf: try recognizeRegion(x0: 0.102, y0: y0, x1: 0.233, y1: y1, scale: 1.8))
}

titleHits.sort { ($0.y + $0.h / 2.0) > ($1.y + $1.h / 2.0) }
var uniqueTitles: [OcrBox] = []
for item in titleHits {
  let cy = item.y + item.h / 2.0
  if let idx = uniqueTitles.firstIndex(where: { abs(($0.y + $0.h / 2.0) - cy) < 0.0075 }) {
    if item.text.count > uniqueTitles[idx].text.count {
      uniqueTitles[idx] = item
    }
  } else {
    uniqueTitles.append(item)
  }
}

let rowTargets = Array(uniqueTitles.prefix(50))
var parsedBuffer = [RawRow?](repeating: nil, count: rowTargets.count)
let bufferLock = NSLock()
let halfRowH = 0.0072

DispatchQueue.concurrentPerform(iterations: rowTargets.count) { idx in
  let titleBox = rowTargets[idx]
  let cy = titleBox.y + titleBox.h / 2.0
  let y0 = max(0.001, cy - halfRowH)
  let y1 = min(tableTopY, cy + halfRowH)

  let pos = recognizeCell(x0: 0.034, y0: y0, x1: 0.067, y1: y1)
  let prevPos = recognizeCell(x0: 0.068, y0: y0, x1: 0.099, y1: y1)
  let distNat = recognizeCell(x0: 0.234, y0: y0, x1: 0.327, y1: y1)
  let weeksLabel = recognizeCell(x0: 0.327, y0: y0, x1: 0.364, y1: y1)
  let colA = recognizeCell(x0: 0.364, y0: y0, x1: 0.423, y1: y1)
  let colB = recognizeCell(x0: 0.426, y0: y0, x1: 0.478, y1: y1)
  let pctChange = recognizeCell(x0: 0.478, y0: y0, x1: 0.511, y1: y1)
  let cinemas = recognizeCell(x0: 0.511, y0: y0, x1: 0.558, y1: y1)
  let avgPerCinema = recognizeCell(x0: 0.558, y0: y0, x1: 0.600, y1: y1)
  let prevCinemas = recognizeCell(x0: 0.600, y0: y0, x1: 0.640, y1: y1)
  let cinemaDelta = recognizeCell(x0: 0.640, y0: y0, x1: 0.675, y1: y1)
  let prevColA = recognizeCell(x0: 0.675, y0: y0, x1: 0.733, y1: y1)
  let prevColB = recognizeCell(x0: 0.733, y0: y0, x1: 0.788, y1: y1)
  let allColA = recognizeCell(x0: 0.788, y0: y0, x1: 0.851, y1: y1)
  let allColB = recognizeCell(x0: 0.851, y0: y0, x1: 0.910, y1: y1)
  let releaseDate = recognizeCell(x0: 0.911, y0: y0, x1: 0.975, y1: y1)

  let row = RawRow(
    cy: cy,
    pos: pos,
    prevPos: prevPos,
    titolo: titleBox.text,
    distNat: distNat,
    weeksLabel: weeksLabel,
    colA: colA,
    colB: colB,
    pctChange: pctChange,
    cinemas: cinemas,
    avgPerCinema: avgPerCinema,
    prevCinemas: prevCinemas,
    cinemaDelta: cinemaDelta,
    prevColA: prevColA,
    prevColB: prevColB,
    allColA: allColA,
    allColB: allColB,
    releaseDate: releaseDate
  )

  bufferLock.lock()
  parsedBuffer[idx] = row
  bufferLock.unlock()
}

let parsedRows = parsedBuffer.compactMap { $0 }
let output = OcrDocument(header: headerBoxes, rows: parsedRows)
let encoder = JSONEncoder()
let data = try encoder.encode(output)
if let jsonStr = String(data: data, encoding: .utf8) {
  print(jsonStr)
}
