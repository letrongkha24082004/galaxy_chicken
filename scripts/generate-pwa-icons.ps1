param(
    [Parameter(Mandatory = $true)]
    [string]$Source,

    [Parameter(Mandatory = $true)]
    [string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

if (-not ('GalaxyChicken.IconProcessor' -as [type])) {
    Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

namespace GalaxyChicken
{
    public static class IconProcessor
    {
        private static Bitmap RemoveMagentaBackground(string sourcePath)
        {
            using (var source = new Bitmap(sourcePath))
            {
                var converted = new Bitmap(
                    source.Width,
                    source.Height,
                    PixelFormat.Format32bppArgb
                );

                using (var graphics = Graphics.FromImage(converted))
                {
                    graphics.DrawImageUnscaled(source, 0, 0);
                }

                var bounds = new Rectangle(0, 0, converted.Width, converted.Height);
                var data = converted.LockBits(
                    bounds,
                    ImageLockMode.ReadWrite,
                    PixelFormat.Format32bppArgb
                );

                try
                {
                    var length = Math.Abs(data.Stride) * data.Height;
                    var pixels = new byte[length];
                    Marshal.Copy(data.Scan0, pixels, 0, length);

                    for (var y = 0; y < data.Height; y++)
                    {
                        var row = y * Math.Abs(data.Stride);
                        for (var x = 0; x < data.Width; x++)
                        {
                            var offset = row + (x * 4);
                            var blue = pixels[offset];
                            var green = pixels[offset + 1];
                            var red = pixels[offset + 2];

                            var distance = Math.Sqrt(
                                Math.Pow(red - 255, 2) +
                                Math.Pow(green, 2) +
                                Math.Pow(blue - 255, 2)
                            );

                            double coverage;
                            if (distance <= 12)
                            {
                                coverage = 0;
                            }
                            else if (distance >= 220)
                            {
                                coverage = 1;
                            }
                            else
                            {
                                var normalized = (distance - 12) / 208;
                                coverage = normalized * normalized * (3 - (2 * normalized));
                            }

                            var alpha = (byte)Math.Round(255 * coverage);
                            pixels[offset + 3] = alpha;

                            if (alpha > 0)
                            {
                                var magentaExcess = Math.Max(0, ((red + blue) / 2) - green);
                                if (magentaExcess > 12)
                                {
                                    var despill = magentaExcess - 8;
                                    pixels[offset] = (byte)Math.Max(0, blue - despill);
                                    pixels[offset + 2] = (byte)Math.Max(0, red - despill);
                                }
                            }
                        }
                    }

                    Marshal.Copy(pixels, 0, data.Scan0, length);
                }
                finally
                {
                    converted.UnlockBits(data);
                }

                return converted;
            }
        }

        private static void SaveSquare(Bitmap source, string outputPath, int size)
        {
            using (var output = new Bitmap(size, size, PixelFormat.Format32bppArgb))
            {
                output.SetResolution(96, 96);
                using (var graphics = Graphics.FromImage(output))
                {
                    graphics.CompositingMode = CompositingMode.SourceCopy;
                    graphics.CompositingQuality = CompositingQuality.HighQuality;
                    graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    graphics.SmoothingMode = SmoothingMode.HighQuality;
                    graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    graphics.Clear(Color.Transparent);
                    graphics.DrawImage(
                        source,
                        new Rectangle(0, 0, size, size),
                        new Rectangle(0, 0, source.Width, source.Height),
                        GraphicsUnit.Pixel
                    );
                }

                output.Save(outputPath, ImageFormat.Png);
            }
        }

        public static void Generate(string sourcePath, string outputDirectory)
        {
            Directory.CreateDirectory(outputDirectory);
            using (var transparent = RemoveMagentaBackground(sourcePath))
            {
                SaveSquare(transparent, Path.Combine(outputDirectory, "app-icon-1024.png"), 1024);
                SaveSquare(transparent, Path.Combine(outputDirectory, "app-icon-512.png"), 512);
                SaveSquare(transparent, Path.Combine(outputDirectory, "app-icon-192.png"), 192);
                SaveSquare(transparent, Path.Combine(outputDirectory, "apple-touch-icon.png"), 180);
            }
        }
    }
}
'@
}

[GalaxyChicken.IconProcessor]::Generate(
    (Resolve-Path -LiteralPath $Source).Path,
    (Resolve-Path -LiteralPath $OutputDirectory).Path
)

Write-Output 'Generated PWA icons: 1024px, 512px, 192px, and 180px.'
