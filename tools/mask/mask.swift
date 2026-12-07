// 用 macOS Vision「主体抠图」给每张插画生成人物遮罩（白 = 人物，黑 = 背景），供迷雾 / 砖块做剪影
// swift tools/mask/mask.swift <in.jpg> <out.png> [maxSide]
import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
let inURL = URL(fileURLWithPath: args[1]), outURL = URL(fileURLWithPath: args[2])
let maxSide = args.count > 3 ? Double(args[3])! : 512
let handler = VNImageRequestHandler(url: inURL)
let req = VNGenerateForegroundInstanceMaskRequest()
try handler.perform([req])
guard let obs = req.results?.first else { print("NO_SUBJECT"); exit(2) }
let buf = try obs.generateScaledMaskForImage(forInstances: obs.allInstances, from: handler)
var img = CIImage(cvPixelBuffer: buf)
let k = maxSide / max(img.extent.width, img.extent.height)
img = img.transformed(by: CGAffineTransform(scaleX: k, y: k))
let ctx = CIContext()
let cg = ctx.createCGImage(img, from: img.extent, format: .L8, colorSpace: CGColorSpaceCreateDeviceGray())!
let dest = CGImageDestinationCreateWithURL(outURL as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dest, cg, nil)
CGImageDestinationFinalize(dest)
print("ok", Int(img.extent.width), Int(img.extent.height), obs.allInstances.count)
