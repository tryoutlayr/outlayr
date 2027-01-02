import UIKit

/// The page as a few soft colors. The system's own blurs are not for this: behind them the length of an amount and the
/// height of a bar still show. Nor is more color: a balance in the red would.
enum PageBlur {
  /// Points per pixel. The picture never holds more detail than this.
  private static let step: CGFloat = 8
  /// Pixels. Three boxes of this radius are as good as a gaussian of 76 points.
  private static let radius = 9

  /// Every window of the app, or a sheet would be missing. Nil when there is nothing to draw.
  static func take(_ scene: UIWindowScene) -> UIImage? {
    let windows = scene.windows.filter { !$0.isHidden && $0.alpha > 0 }.sorted { $0.windowLevel < $1.windowLevel }
    guard let size = windows.first?.bounds.size else { return nil }
    let width = Int(size.width / step), height = Int(size.height / step)
    guard width > 0, height > 0 else { return nil }

    var pixels = [UInt8](repeating: 255, count: width * height * 4)
    let image = pixels.withUnsafeMutableBytes { bytes -> CGImage? in
      guard let context = CGContext(
        data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
      ) else { return nil }
      context.translateBy(x: 0, y: CGFloat(height))
      context.scaleBy(x: CGFloat(width) / size.width, y: -CGFloat(height) / size.height)
      UIGraphicsPushContext(context)
      for window in windows {
        window.drawHierarchy(in: window.frame, afterScreenUpdates: false)
      }
      UIGraphicsPopContext()
      soften(bytes.bindMemory(to: UInt8.self), width, height)
      return context.makeImage()
    }
    return image.map { UIImage(cgImage: $0) }
  }

  private static func soften(_ pixels: UnsafeMutableBufferPointer<UInt8>, _ width: Int, _ height: Int) {
    for channel in 0..<3 {
      for _ in 0..<3 {
        for y in 0..<height { box(pixels, from: y * width * 4 + channel, step: 4, count: width) }
        for x in 0..<width { box(pixels, from: x * 4 + channel, step: width * 4, count: height) }
      }
    }
  }

  /// The mean of each pixel's neighbors in one row or column. Past an edge its last pixel goes on.
  private static func box(_ pixels: UnsafeMutableBufferPointer<UInt8>, from: Int, step: Int, count: Int) {
    let line = (0..<count).map { Int(pixels[from + $0 * step]) }
    func at(_ i: Int) -> Int { line[max(0, min(count - 1, i))] }
    let size = 2 * radius + 1
    var sum = (-radius...radius).reduce(0) { $0 + at($1) }
    for i in 0..<count {
      pixels[from + i * step] = UInt8((sum + size / 2) / size)
      sum += at(i + radius + 1) - at(i - radius)
    }
  }
}
