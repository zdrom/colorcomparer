import { useMemo, useState, useRef, useCallback, useEffect } from "react";

// React single-file app with Tailwind styling
// Enhanced color comparison tool for cabinet paint matching
// Features: photo color extraction, lighting adjustment, Delta E color matching

const START_COLORS = [
  { name: "Accessible Beige", hex: "#D1C7B8" },
  { name: "Maple White Chocolate", hex: "#E8E4D9" },
  { name: "Maple Irish Creme", hex: "#DAD5CF" },
  { name: "Maple Buff", hex: "#E5DBC7" },
  { name: "Maple Chai Latte", hex: "#D9CFC0" },
];

// ---------- Color Utilities ----------
function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

function srgbToLinear(c) {
  c = c / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function rgbToXyz({ r, g, b }) {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);
  // sRGB D65
  const X = rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375;
  const Y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175;
  const Z = rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041;
  return { X: X * 100, Y: Y * 100, Z: Z * 100 };
}

function xyzToLab({ X, Y, Z }) {
  const Xn = 95.047, Yn = 100.0, Zn = 108.883; // D65 reference white
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X / Xn);
  const fy = f(Y / Yn);
  const fz = f(Z / Zn);
  const L = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const b = 200 * (fy - fz);
  return { L, a, b };
}

function hexToLab(hex) {
  return xyzToLab(rgbToXyz(hexToRgb(hex)));
}

function deltaE76(l1, l2) {
  return Math.sqrt(
    (l1.L - l2.L) ** 2 + (l1.a - l2.a) ** 2 + (l1.b - l2.b) ** 2
  );
}

function rgbToHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h, s, l = (max + min) / 2;
  if (max === min) {
    h = s = 0; // achromatic
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
      default: h = 0;
    }
    h /= 6;
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

function relLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const f = (v) => {
    v = v / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const rl = 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  return rl;
}

function contrastRatio(hex1, hex2) {
  const L1 = relLuminance(hex1);
  const L2 = relLuminance(hex2);
  const [hi, lo] = [Math.max(L1, L2), Math.min(L1, L2)];
  return (hi + 0.05) / (lo + 0.05);
}

function suggestedTextColor(hex) {
  const cBlack = contrastRatio(hex, "#000000");
  const cWhite = contrastRatio(hex, "#FFFFFF");
  return cBlack >= cWhite ? "#000000" : "#FFFFFF";
}

function format(n, d = 2) {
  return Number(n).toFixed(d);
}

// ---------- Color Extraction Utilities ----------
function rgbToHex(r, g, b) {
  return "#" + [r, g, b].map(x => {
    const hex = Math.round(x).toString(16);
    return hex.length === 1 ? "0" + hex : hex;
  }).join("").toUpperCase();
}

function extractDominantColors(canvas, numColors = 6) {
  const ctx = canvas.getContext('2d');
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;
  
  // Sample pixels (every nth pixel to reduce computation)
  const sampleRate = Math.max(1, Math.floor(data.length / (4 * 10000)));
  const colors = [];
  const pixelPositions = [];
  
  for (let i = 0; i < data.length; i += 4 * sampleRate) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const alpha = data[i + 3];
    
    // Skip transparent pixels and very dark/bright pixels
    if (alpha < 128 || (r + g + b) < 50 || (r + g + b) > 700) continue;
    
    // Calculate pixel position
    const pixelIndex = i / 4;
    const x = pixelIndex % canvas.width;
    const y = Math.floor(pixelIndex / canvas.width);
    
    colors.push({ r, g, b, count: 1, x, y });
    pixelPositions.push({ x, y, r, g, b });
  }
  
  // Simple k-means clustering for dominant colors
  return clusterColors(colors, numColors, pixelPositions, canvas.width, canvas.height);
}

function clusterColors(pixels, k, pixelPositions, canvasWidth, canvasHeight) {
  if (pixels.length === 0) return [];
  
  // Initialize centroids randomly
  let centroids = [];
  for (let i = 0; i < k; i++) {
    const randomPixel = pixels[Math.floor(Math.random() * pixels.length)];
    centroids.push({ r: randomPixel.r, g: randomPixel.g, b: randomPixel.b });
  }
  
  let finalClusters = [];
  
  // Run k-means for a few iterations
  for (let iter = 0; iter < 10; iter++) {
    const clusters = Array(k).fill().map(() => []);
    
    // Assign each pixel to nearest centroid
    pixels.forEach(pixel => {
      let minDist = Infinity;
      let closestCluster = 0;
      
      centroids.forEach((centroid, i) => {
        const dist = Math.sqrt(
          Math.pow(pixel.r - centroid.r, 2) +
          Math.pow(pixel.g - centroid.g, 2) +
          Math.pow(pixel.b - centroid.b, 2)
        );
        if (dist < minDist) {
          minDist = dist;
          closestCluster = i;
        }
      });
      
      clusters[closestCluster].push(pixel);
    });
    
    finalClusters = clusters;
    
    // Update centroids
    centroids = clusters.map(cluster => {
      if (cluster.length === 0) return centroids[0]; // Keep old centroid if cluster is empty
      
      const sum = cluster.reduce((acc, pixel) => ({
        r: acc.r + pixel.r,
        g: acc.g + pixel.g,
        b: acc.b + pixel.b
      }), { r: 0, g: 0, b: 0 });
      
      return {
        r: Math.round(sum.r / cluster.length),
        g: Math.round(sum.g / cluster.length),
        b: Math.round(sum.b / cluster.length)
      };
    });
  }
  
  // For each cluster, find representative sample points
  return centroids.map((centroid, i) => {
    const clusterPixels = finalClusters[i] || [];
    
    // Find sample points that best represent this cluster
    const samplePoints = [];
    if (clusterPixels.length > 0) {
      // Get up to 8 sample points spread across the cluster
      const sampleCount = Math.min(8, Math.max(1, Math.floor(clusterPixels.length / 50)));
      const step = Math.max(1, Math.floor(clusterPixels.length / sampleCount));
      
      for (let j = 0; j < clusterPixels.length; j += step) {
        if (samplePoints.length >= sampleCount) break;
        const pixel = clusterPixels[j];
        samplePoints.push({
          x: (pixel.x / canvasWidth) * 100, // Convert to percentage
          y: (pixel.y / canvasHeight) * 100
        });
      }
    }
    
    return {
      ...centroid,
      hex: rgbToHex(centroid.r, centroid.g, centroid.b),
      name: `Extracted Color ${i + 1}`,
      samplePoints: samplePoints
    };
  });
}

function adjustForLighting(hexColor, adjustment) {
  const { r, g, b } = hexToRgb(hexColor);
  const { h, s, l } = rgbToHsl({ r, g, b });
  
  // Adjust lightness based on lighting conditions
  let newL = l;
  switch (adjustment) {
    case 'warmer':
      newL = Math.min(100, l * 1.1);
      break;
    case 'cooler':
      newL = Math.max(0, l * 0.9);
      break;
    case 'brighter':
      newL = Math.min(100, l + 15);
      break;
    case 'darker':
      newL = Math.max(0, l - 15);
      break;
    default:
      break;
  }
  
  return hslToHex(h, s, newL);
}

function hslToHex(h, s, l) {
  h = h / 360;
  s = s / 100;
  l = l / 100;
  
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1/6) return p + (q - p) * 6 * t;
    if (t < 1/2) return q;
    if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
    return p;
  };
  
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1/3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1/3);
  }
  
  return rgbToHex(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255));
}

// ---------- Self-tests (run once) ----------
(function runTests() {
  const almost = (a, b, eps = 0.15) => Math.abs(a - b) <= eps;
  try {
    const w = hexToRgb("#FFFFFF");
    if (!(w.r === 255 && w.g === 255 && w.b === 255)) throw new Error("hexToRgb(#FFFFFF)");
    const cr = contrastRatio("#000000", "#FFFFFF");
    if (!almost(cr, 21, 0.2)) throw new Error("contrastRatio ~21:1 black/white");
    const d0 = deltaE76(hexToLab("#123456"), hexToLab("#123456"));
    if (!almost(d0, 0, 1e-6)) throw new Error("ΔE76 identical colors = 0");
    const g = rgbToHsl(hexToRgb("#808080"));
    if (!(Math.round(g.s) === 0)) throw new Error("rgbToHsl gray saturation = 0");
    const de = deltaE76(hexToLab("#D1C7B8"), hexToLab("#D9CFC0"));
    if (!(de > 0)) throw new Error("ΔE76 positive for different colors");
    // eslint-disable-next-line no-console
    console.log("ColorMatcher self-tests passed");
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error("ColorMatcher self-tests FAILED:", e);
  }
})();

// ---------- Main Component ----------
export default function ColorMatcher() {
  const [colors, setColors] = useState(START_COLORS);
  const [baseName, setBaseName] = useState("Accessible Beige");
  const [zoom, setZoom] = useState(1);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newColorName, setNewColorName] = useState("");
  const [newColorHex, setNewColorHex] = useState("");
  const [editingColor, setEditingColor] = useState(null);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  
  // Photo analysis state
  const [uploadedImage, setUploadedImage] = useState(null);
  const [extractedColors, setExtractedColors] = useState([]);
  const [selectedExtractedColor, setSelectedExtractedColor] = useState(null);
  const [lightingAdjustment, setLightingAdjustment] = useState('none');
  const [hoveredColorIndex, setHoveredColorIndex] = useState(null);

  const enriched = useMemo(() => {
    const base = colors.find((c) => c.name === baseName) || colors[0];
    const baseLab = hexToLab(base.hex);
    const baseHsl = rgbToHsl(hexToRgb(base.hex));

    return colors.map((c) => {
      const lab = hexToLab(c.hex);
      const hsl = rgbToHsl(hexToRgb(c.hex));
      const dE = deltaE76(lab, baseLab);
      const hueDelta = angularDiff(hsl.h, baseHsl.h);
      const sDelta = hsl.s - baseHsl.s;
      const lDelta = hsl.l - baseHsl.l;
      const wcagBlack = contrastRatio(c.hex, "#000000");
      const wcagWhite = contrastRatio(c.hex, "#FFFFFF");
      return { ...c, lab, hsl, dE, hueDelta, sDelta, lDelta, wcagBlack, wcagWhite };
    });
  }, [colors, baseName]);

  const baseColor = enriched.find((c) => c.name === baseName) || enriched[0];

  const sortedBySimilarity = useMemo(() => {
    return enriched.filter((c) => c.name !== baseName).sort((a, b) => a.dE - b.dE);
  }, [enriched, baseName]);

  const addColor = () => {
    if (newColorName.trim() && newColorHex.match(/^#[0-9A-Fa-f]{6}$/)) {
      setColors([...colors, { name: newColorName.trim(), hex: newColorHex.toUpperCase() }]);
      setNewColorName("");
      setNewColorHex("");
      setShowAddForm(false);
    }
  };

  const deleteColor = (colorName) => {
    const newColors = colors.filter(c => c.name !== colorName);
    setColors(newColors);
    if (baseName === colorName && newColors.length > 0) {
      setBaseName(newColors[0].name);
    }
  };

  const updateColor = (oldName, newName, newHex) => {
    if (newName.trim() && newHex.match(/^#[0-9A-Fa-f]{6}$/)) {
      const updatedColors = colors.map(c => 
        c.name === oldName 
          ? { name: newName.trim(), hex: newHex.toUpperCase() }
          : c
      );
      setColors(updatedColors);
      if (baseName === oldName) {
        setBaseName(newName.trim());
      }
      setEditingColor(null);
    }
  };

  const handleImageUpload = (event) => {
    const file = event.target.files[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          // Create canvas for color extraction
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          
          // Resize image for faster processing
          const maxSize = 400;
          const ratio = Math.min(maxSize / img.width, maxSize / img.height);
          canvas.width = img.width * ratio;
          canvas.height = img.height * ratio;
          
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          
          // Extract dominant colors
          const colors = extractDominantColors(canvas);
          setExtractedColors(colors);
          setUploadedImage(e.target.result);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }
  };

  const addExtractedColor = (extractedColor) => {
    const adjustedHex = lightingAdjustment !== 'none' 
      ? adjustForLighting(extractedColor.hex, lightingAdjustment)
      : extractedColor.hex;
    
    const colorName = `Photo Color ${colors.length + 1}`;
    const newColor = { name: colorName, hex: adjustedHex };
    
    setColors([...colors, newColor]);
    setSelectedExtractedColor(null);
  };

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <div className="mx-auto max-w-10xl px-4 py-8">
        <header className="mb-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex-1">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Color Matcher</h1>
              <p className="text-neutral-600 text-sm sm:text-base">Compare paint colors, visualize relationships, and analyze similarity using ΔE76.</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="flex items-center gap-2">
                <label className="text-sm text-neutral-600 whitespace-nowrap">Base color:</label>
                <select
                  className="rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm shadow-sm hover:border-neutral-400 focus:outline-none min-w-0 flex-1 sm:w-48"
                  value={baseName}
                  onChange={(e) => setBaseName(e.target.value)}
                >
                  {enriched.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <button
                onClick={() => setShowAddForm(!showAddForm)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg font-medium transition-colors whitespace-nowrap"
              >
                {showAddForm ? 'Cancel' : 'Add Color'}
              </button>
            </div>
          </div>
          
          {showAddForm && (
            <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-xl">
              <h3 className="text-sm font-semibold text-blue-900 mb-3">Add New Color</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  placeholder="Color name"
                  value={newColorName}
                  onChange={(e) => setNewColorName(e.target.value)}
                  className="px-3 py-2 border border-blue-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <input
                  type="text"
                  placeholder="#HEXCOD"
                  value={newColorHex}
                  onChange={(e) => setNewColorHex(e.target.value)}
                  className="px-3 py-2 border border-blue-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  onClick={addColor}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded-lg font-medium transition-colors"
                >
                  Add Color
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Photo Analysis Section */}
        <section className="mb-10">
          <div className="rounded-2xl bg-gradient-to-br from-purple-50 to-pink-50 border border-purple-200 p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2 bg-purple-600 rounded-lg">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </div>
              <div className="flex-1">
                <h2 className="text-xl font-bold text-purple-900">Cabinet Photo Analysis</h2>
                <p className="text-purple-700 text-sm">Upload inspiration photos to extract cabinet colors and find paint matches</p>
              </div>
            </div>
            
            {!uploadedImage ? (
              <div className="space-y-4">
                <label className="flex flex-col items-center justify-center w-full h-64 border-2 border-purple-300 border-dashed rounded-lg cursor-pointer bg-purple-50 hover:bg-purple-100 transition-colors">
                  <div className="flex flex-col items-center justify-center pt-5 pb-6">
                    <svg className="w-8 h-8 mb-4 text-purple-500" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 20 16">
                      <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 13h3a3 3 0 0 0 0-6h-.025A5.56 5.56 0 0 0 16 6.5 5.5 5.5 0 0 0 5.207 5.021C5.137 5.017 5.071 5 5 5a4 4 0 0 0 0 8h2.167M10 15V6m0 0L8 8m2-2 2 2"/>
                    </svg>
                    <p className="mb-2 text-sm text-purple-500"><span className="font-semibold">Click to upload</span> or drag and drop</p>
                    <p className="text-xs text-purple-400">PNG, JPG, GIF up to 10MB</p>
                  </div>
                  <input type="file" className="hidden" onChange={handleImageUpload} accept="image/*" />
                </label>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Uploaded Image */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-purple-800">Uploaded Image</h3>
                      <button
                        onClick={() => {
                          setUploadedImage(null);
                          setExtractedColors([]);
                          setSelectedExtractedColor(null);
                        }}
                        className="text-xs px-3 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg transition-colors"
                      >
                        Upload New
                      </button>
                    </div>
                    <div className="rounded-lg overflow-hidden border border-purple-200 relative">
                      <img src={uploadedImage} alt="Uploaded cabinet" className="w-full h-64 object-cover" />
                      {/* Color sample points overlay */}
                      {extractedColors.map((color, colorIndex) => (
                        <div key={colorIndex}>
                          {(hoveredColorIndex === colorIndex || hoveredColorIndex === null) && 
                            color.samplePoints?.map((point, pointIndex) => (
                              <div
                                key={`${colorIndex}-${pointIndex}`}
                                className={`absolute w-3 h-3 border-2 border-white rounded-full shadow-lg transition-all duration-200 ${
                                  hoveredColorIndex === colorIndex ? 'scale-150 z-20' : 'z-10'
                                }`}
                                style={{
                                  left: `${point.x}%`,
                                  top: `${point.y}%`,
                                  backgroundColor: color.hex,
                                  transform: `translate(-50%, -50%) ${hoveredColorIndex === colorIndex ? 'scale(1.5)' : ''}`,
                                  opacity: hoveredColorIndex === null || hoveredColorIndex === colorIndex ? 1 : 0.3
                                }}
                              />
                            ))
                          }
                        </div>
                      ))}
                    </div>
                  </div>
                  
                  {/* Extracted Colors */}
                  <div className="space-y-3">
                    <h3 className="font-semibold text-purple-800">Extracted Colors</h3>
                    {extractedColors.length > 0 ? (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {extractedColors.map((color, i) => (
                            <ExtractedColorCard 
                              key={i} 
                              color={color} 
                              colorIndex={i}
                              lightingAdjustment={lightingAdjustment}
                              onSelect={() => setSelectedExtractedColor(color)}
                              onAdd={() => addExtractedColor(color)}
                              isSelected={selectedExtractedColor?.hex === color.hex}
                              onHover={setHoveredColorIndex}
                            />
                          ))}
                        </div>
                        
                        {/* Lighting Adjustment */}
                        <div className="mt-4 p-4 bg-white rounded-lg border border-purple-200">
                          <h4 className="font-medium text-purple-800 mb-3">Lighting Adjustment</h4>
                          <p className="text-xs text-purple-600 mb-3">Adjust for different lighting conditions in your space:</p>
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            {[
                              { value: 'none', label: 'No Adjustment' },
                              { value: 'warmer', label: 'Warmer Light' },
                              { value: 'cooler', label: 'Cooler Light' },
                              { value: 'brighter', label: 'Brighter' },
                              { value: 'darker', label: 'Darker' }
                            ].map(adj => (
                              <button
                                key={adj.value}
                                onClick={() => setLightingAdjustment(adj.value)}
                                className={`px-2 py-1 text-xs rounded transition-colors ${
                                  lightingAdjustment === adj.value
                                    ? 'bg-purple-600 text-white'
                                    : 'bg-purple-100 text-purple-700 hover:bg-purple-200'
                                }`}
                              >
                                {adj.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center justify-center h-32 bg-purple-50 rounded-lg border border-purple-200">
                        <p className="text-purple-600 text-sm">Extracting colors from image...</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Swatches */}
        <section className="mb-10">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">Color Swatches</h2>
            <p className="text-sm text-neutral-500">Base color highlighted in gold</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
            {enriched.map((c) => (
              <SwatchCard 
                key={c.name} 
                c={c} 
                isBase={c.name === baseName}
                onDelete={deleteColor}
                onEdit={setEditingColor}
                editingColor={editingColor}
                onUpdate={updateColor}
              />
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
          {/* HSL Chart */}
          <section className="rounded-2xl bg-white shadow-sm border border-neutral-200 p-4 min-w-0">
            <div className="flex flex-col gap-3 mb-4">
              <h2 className="text-lg font-semibold">HSL Color Chart</h2>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex items-center gap-2 text-sm text-neutral-700">
                  <span className="text-neutral-500 whitespace-nowrap">Zoom:</span>
                  <input
                    type="range"
                    min={0.5}
                    max={4}
                    step={0.1}
                    value={zoom}
                    onChange={(e) => setZoom(parseFloat(e.target.value))}
                    className="flex-1 min-w-0 accent-neutral-600"
                  />
                  <span className="tabular-nums text-right whitespace-nowrap">{zoom.toFixed(1)}×</span>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => setZoom((z) => Math.min(4, z + 0.2))} className="px-2 py-1 rounded-lg border border-neutral-300 hover:bg-neutral-50 text-sm">+</button>
                  <button onClick={() => setZoom((z) => Math.max(0.5, z - 0.2))} className="px-2 py-1 rounded-lg border border-neutral-300 hover:bg-neutral-50 text-sm">−</button>
                  <button onClick={() => setZoom(1)} className="px-2 py-1 rounded-lg border border-neutral-300 hover:bg-neutral-50 text-sm whitespace-nowrap">Reset</button>
                </div>
              </div>
            </div>
            <p className="text-sm text-neutral-600 mb-4">Interactive HSL chart - use mouse wheel to zoom, click and drag to pan. Hue on X-axis (0°-360°), Saturation on Y-axis (0%-100%).</p>
            <HSLChart 
              points={enriched} 
              baseName={baseName} 
              zoom={zoom} 
              setZoom={setZoom}
              panX={panX}
              panY={panY}
              setPanX={setPanX}
              setPanY={setPanY}
            />
          </section>

          {/* Comparer */}
          <section className="rounded-2xl bg-white shadow-sm border border-neutral-200 p-4 min-w-0">
            <h2 className="text-lg font-semibold mb-1">Similarity Comparison</h2>
            <p className="text-sm text-neutral-600 mb-4">Sorted by similarity to <span className="px-2 py-1 bg-amber-100 text-amber-800 rounded font-medium">{baseName}</span> using ΔE76. Lower values = more similar.</p>
            <ComparerTable base={baseColor} items={sortedBySimilarity} />
          </section>
        </div>

        {/* Delta E Explainer */}
        <section className="mt-10 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200 p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-blue-600 rounded-lg">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-blue-900">Understanding ΔE76 (Delta E)</h2>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-blue-800 mb-2">What is ΔE76?</h3>
                <p className="text-sm text-blue-700 leading-relaxed">
                  ΔE76 (Delta E) measures the <strong>perceptual difference</strong> between two colors in the CIELAB color space. 
                  It's based on how the human eye actually perceives color differences, not just mathematical RGB values.
                </p>
              </div>
              
              <div>
                <h3 className="font-semibold text-blue-800 mb-2">The Science</h3>
                <p className="text-sm text-blue-700 leading-relaxed">
                  Colors are converted to LAB space (Lightness, A-green/red, B-blue/yellow), then the Euclidean distance 
                  is calculated: <code className="bg-white px-1 py-0.5 rounded text-xs font-mono">√[(L₁-L₂)² + (a₁-a₂)² + (b₁-b₂)²]</code>
                </p>
              </div>
            </div>
            
            <div className="space-y-3">
              <h3 className="font-semibold text-blue-800 mb-3">Interpretation Scale</h3>
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <span className="px-3 py-1 bg-emerald-100 text-emerald-700 rounded-full text-xs font-medium min-w-[90px] text-center">0 - 2</span>
                  <span className="text-sm text-blue-700"><strong>Near match</strong> - Imperceptible to most observers</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="px-3 py-1 bg-lime-100 text-lime-700 rounded-full text-xs font-medium min-w-[90px] text-center">2 - 6</span>
                  <span className="text-sm text-blue-700"><strong>Very close</strong> - Perceptible through close observation</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="px-3 py-1 bg-amber-100 text-amber-800 rounded-full text-xs font-medium min-w-[90px] text-center">6 - 10</span>
                  <span className="text-sm text-blue-700"><strong>Close</strong> - Perceptible at a glance</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="px-3 py-1 bg-rose-100 text-rose-700 rounded-full text-xs font-medium min-w-[90px] text-center">10+</span>
                  <span className="text-sm text-blue-700"><strong>Different</strong> - Colors are clearly different</span>
                </div>
              </div>
            </div>
          </div>
          
          <div className="bg-white rounded-lg p-4 border border-blue-200">
            <h3 className="font-semibold text-blue-800 mb-2">Professional Applications</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm text-blue-700">
              <div>
                <strong>Print & Design:</strong> Ensuring color consistency across different materials and lighting conditions.
              </div>
              <div>
                <strong>Paint Matching:</strong> Finding the closest color match when exact pigments aren't available.
              </div>
              <div>
                <strong>Quality Control:</strong> Maintaining color standards in manufacturing and production.
              </div>
            </div>
          </div>
        </section>
        
        {/* Metric Explainer */}
        <section className="mt-6 rounded-2xl bg-white border border-neutral-200 p-4">
          <h2 className="text-lg font-semibold mb-3">Color Metrics Guide</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ul className="space-y-2 text-sm text-neutral-700">
              <li><strong>Hue (H):</strong> Color family around the wheel (0–360°). Nearby hues feel related.</li>
              <li><strong>Saturation (S):</strong> Color intensity (0% = gray, 100% = vivid). Distance from wheel center.</li>
            </ul>
            <ul className="space-y-2 text-sm text-neutral-700">
              <li><strong>Lightness (L):</strong> Perceived brightness (0% = black, 100% = white).</li>
              <li><strong>WCAG Contrast:</strong> Text readability ratio. 4.5:1+ recommended for accessibility.</li>
            </ul>
          </div>
        </section>

        <footer className="mt-10 text-xs text-neutral-500">
          <p>Tips: ΔE &lt; 2 is near indistinguishable; 2–6 is very close; 6–10 is moderately close; 10+ is visibly different.</p>
        </footer>
      </div>
    </div>
  );
}

function angularDiff(a, b) {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function SwatchCard({ c, isBase, onDelete, onEdit, editingColor, onUpdate }) {
  const textColor = suggestedTextColor(c.hex);
  const isEditing = editingColor?.name === c.name;
  const [editName, setEditName] = useState(c.name);
  const [editHex, setEditHex] = useState(c.hex);
  
  const handleEdit = () => {
    onEdit({ name: c.name, hex: c.hex });
    setEditName(c.name);
    setEditHex(c.hex);
  };
  
  const handleSave = () => {
    onUpdate(c.name, editName, editHex);
  };
  
  const handleCancel = () => {
    onEdit(null);
    setEditName(c.name);
    setEditHex(c.hex);
  };
  
  return (
    <div className={`rounded-2xl overflow-hidden border-2 transition-all duration-200 ${
      isBase 
        ? "border-amber-400 ring-4 ring-amber-200 shadow-lg transform scale-[1.02]" 
        : "border-neutral-200 hover:border-neutral-300"
    } bg-white shadow-sm`}>
      {isBase && (
        <div className="bg-gradient-to-r from-amber-400 to-amber-500 px-3 py-1">
          <div className="flex items-center justify-center">
            <span className="text-xs font-bold text-amber-900 uppercase tracking-wide">BASE COLOR</span>
          </div>
        </div>
      )}
      
      <div className="p-3">
        {isEditing ? (
          <div className="space-y-2">
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full px-2 py-1 text-sm border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Color name"
            />
            <input
              type="text"
              value={editHex}
              onChange={(e) => setEditHex(e.target.value)}
              className="w-full px-2 py-1 text-sm border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="#HEXCODE"
            />
            <div className="flex gap-1">
              <button
                onClick={handleSave}
                className="flex-1 px-2 py-1 bg-green-600 hover:bg-green-700 text-white text-xs rounded transition-colors"
              >
                Save
              </button>
              <button
                onClick={handleCancel}
                className="flex-1 px-2 py-1 bg-neutral-500 hover:bg-neutral-600 text-white text-xs rounded transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0 flex-1">
                <h3 className="font-medium text-sm leading-tight" title={c.name}>{c.name}</h3>
                <p className="text-xs text-neutral-600 font-mono">{c.hex}</p>
              </div>
              <div className="flex gap-1">
                <button
                  onClick={() => navigator.clipboard?.writeText(c.hex)}
                  className="text-xs rounded border border-neutral-300 px-2 py-1 hover:bg-neutral-50 transition-colors"
                  title="Copy HEX"
                >
                  Copy
                </button>
                <button
                  onClick={handleEdit}
                  className="text-xs rounded border border-blue-300 px-2 py-1 hover:bg-blue-50 text-blue-600 transition-colors"
                  title="Edit color"
                >
                  Edit
                </button>
                <button
                  onClick={() => onDelete(c.name)}
                  className="text-xs rounded border border-red-300 px-2 py-1 hover:bg-red-50 text-red-600 transition-colors"
                  title="Delete color"
                >
                  Del
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      
      {!isEditing && (
        <>
          <div className="aspect-[3/2] relative" style={{ backgroundColor: c.hex, color: textColor }}>
            <div className="h-full w-full flex items-center justify-center text-xs font-medium p-2">
              <span className="bg-white bg-opacity-80 text-neutral-900 px-2 py-1 rounded-lg text-center leading-tight">
                H {format(c.hsl.h,0)}° · S {format(c.hsl.s,0)}% · L {format(c.hsl.l,0)}%
              </span>
            </div>
          </div>
          <div className="grid grid-cols-3 text-center text-[11px] text-neutral-700">
            <div className="py-2 border-t border-neutral-200">
              <span className="block text-[10px] uppercase text-neutral-500 mb-1">ΔE</span>
              <span className="font-medium">{format(c.dE)}</span>
            </div>
            <div className="py-2 border-t border-l border-neutral-200">
              <span className="block text-[10px] uppercase text-neutral-500 mb-1">Hue Δ</span>
              <span className="font-medium">{format(c.hueDelta,0)}°</span>
            </div>
            <div className="py-2 border-t border-l border-neutral-200">
              <span className="block text-[10px] uppercase text-neutral-500 mb-1">Contrast</span>
              <span className="font-medium">{format(c.wcagBlack,1)}:1</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function HSLChart({ points, baseName, zoom, setZoom, panX, panY, setPanX, setPanY }) {
  const width = 500;
  const height = 300;
  const margin = { top: 20, right: 20, bottom: 40, left: 40 };
  const chartWidth = width - margin.left - margin.right;
  const chartHeight = height - margin.top - margin.bottom;
  const svgRef = useRef(null);
  const isDragging = useRef(false);
  const lastMousePos = useRef({ x: 0, y: 0 });
  const [hoveredPoint, setHoveredPoint] = useState(null);

  const toXY = (h, s) => {
    // Return coordinates relative to the chart area (0,0) for zoom group
    const x = (h / 360) * chartWidth;
    const y = ((100 - s) / 100) * chartHeight;
    return { x, y };
  };

  const handleWheel = useCallback((e) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    setZoom(prevZoom => Math.max(0.5, Math.min(4, prevZoom + delta)));
  }, [setZoom]);

  const handleMouseDown = useCallback((e) => {
    isDragging.current = true;
    lastMousePos.current = { x: e.clientX, y: e.clientY };
    e.preventDefault();
  }, []);

  const handleMouseMove = useCallback((e) => {
    if (!isDragging.current) return;
    
    const deltaX = e.clientX - lastMousePos.current.x;
    const deltaY = e.clientY - lastMousePos.current.y;
    
    setPanX(prevX => prevX + deltaX * 0.5);
    setPanY(prevY => prevY + deltaY * 0.5);
    
    lastMousePos.current = { x: e.clientX, y: e.clientY };
    e.preventDefault();
  }, [setPanX, setPanY]);

  const handleMouseUp = useCallback(() => {
    isDragging.current = false;
  }, []);

  const resetView = useCallback(() => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
  }, [setZoom, setPanX, setPanY]);

  useEffect(() => {
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  return (
    <div className="w-full relative">
      <div className="absolute top-2 right-2 z-10 flex gap-1">
        <button
          onClick={resetView}
          className="px-2 py-1 bg-white hover:bg-gray-50 border border-gray-300 rounded text-xs shadow-sm transition-colors"
          title="Reset view"
        >
          ⌂ Reset
        </button>
        <div className="px-2 py-1 bg-white border border-gray-300 rounded text-xs shadow-sm">
          {zoom.toFixed(1)}×
        </div>
      </div>
      
      <svg 
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`} 
        className="w-full h-auto cursor-grab active:cursor-grabbing select-none"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        style={{ touchAction: 'none' }}
      >
        <defs>
          <linearGradient id="chartGradient" x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.8" />
            <stop offset="50%" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#f1f5f9" stopOpacity="0.8" />
          </linearGradient>
          <filter id="dropShadow">
            <feDropShadow dx="1" dy="1" stdDeviation="1" floodOpacity="0.2" />
          </filter>
          <clipPath id="chartClip">
            <rect x={margin.left} y={margin.top} width={chartWidth} height={chartHeight} />
          </clipPath>
        </defs>
        
        {/* Chart background - always visible */}
        <rect 
          x={margin.left} 
          y={margin.top} 
          width={chartWidth} 
          height={chartHeight} 
          fill="url(#chartGradient)" 
          stroke="#cbd5e1" 
          strokeWidth="1" 
        />
        
        {/* Static grid lines - always visible */}
        {/* Vertical grid lines (Hue) */}
        {[0, 60, 120, 180, 240, 300, 360].map((hue) => {
          const x = margin.left + (hue / 360) * chartWidth;
          const strokeWidth = hue % 90 === 0 ? 1.5 : 0.5;
          
          return (
            <g key={`h-${hue}`}>
              <line 
                x1={x} 
                y1={margin.top} 
                x2={x} 
                y2={margin.top + chartHeight} 
                stroke="#e2e8f0" 
                strokeWidth={strokeWidth} 
              />
              <text 
                x={x} 
                y={margin.top + chartHeight + 15} 
                fontSize="10" 
                textAnchor="middle" 
                fill="#64748b" 
                fontWeight="500"
              >
                {hue}°
              </text>
            </g>
          );
        })}
        
        {/* Horizontal grid lines (Saturation) */}
        {[0, 25, 50, 75, 100].map((sat) => {
          const y = margin.top + ((100 - sat) / 100) * chartHeight;
          const strokeWidth = sat % 50 === 0 ? 1.5 : 0.5;
          
          return (
            <g key={`s-${sat}`}>
              <line 
                x1={margin.left} 
                y1={y} 
                x2={margin.left + chartWidth} 
                y2={y} 
                stroke="#e2e8f0" 
                strokeWidth={strokeWidth} 
              />
              <text 
                x={margin.left - 10} 
                y={y + 3} 
                fontSize="10" 
                textAnchor="end" 
                fill="#64748b" 
                fontWeight="500"
              >
                {sat}%
              </text>
            </g>
          );
        })}
        
        {/* Static axis labels - always visible */}
        <text 
          x={margin.left + chartWidth / 2} 
          y={height - 5} 
          fontSize="12" 
          textAnchor="middle" 
          fill="#374151" 
          fontWeight="600"
        >
          Hue (°)
        </text>
        <text 
          x={10} 
          y={margin.top + chartHeight / 2} 
          fontSize="12" 
          textAnchor="middle" 
          fill="#374151" 
          fontWeight="600" 
          transform={`rotate(-90, 10, ${margin.top + chartHeight / 2})`}
        >
          Saturation (%)
        </text>
        
        {/* Zoomable chart content */}
        <g clipPath="url(#chartClip)">
          <g transform={`translate(${margin.left + panX} ${margin.top + panY}) scale(${zoom})`}>
            {/* Color points */}
          {points.map((p) => {
            const { x, y } = toXY(p.hsl.h, p.hsl.s);
            const isBase = p.name === baseName;
            const isHovered = hoveredPoint === p.name;
            
            // Use fixed sizes that will be scaled by the zoom transform
            const baseRadius = isBase ? 8 : isHovered ? 6 : 5;
            const strokeWidth = isBase ? 3 : isHovered ? 2 : 1.5;
            const fontSize = isBase ? 10 : isHovered ? 9 : 8;
            const labelOffsetY = baseRadius + 12;
            
            return (
              <g key={p.name}>
                {/* Point shadow */}
                <circle 
                  cx={x + 1} 
                  cy={y + 1} 
                  r={baseRadius} 
                  fill="rgba(0,0,0,0.2)" 
                  opacity={isHovered ? 0.4 : 0.2}
                />
                
                {/* Lightness indicator (background circle) */}
                <circle 
                  cx={x} 
                  cy={y} 
                  r={baseRadius + 2} 
                  fill="none" 
                  stroke={`hsl(${p.hsl.h}, ${p.hsl.s}%, ${p.hsl.l}%)`} 
                  strokeWidth={1} 
                  opacity={0.3}
                />
                
                {/* Main point */}
                <circle 
                  cx={x} 
                  cy={y} 
                  r={baseRadius} 
                  fill={p.hex} 
                  stroke={isBase ? "#f59e0b" : isHovered ? "#3b82f6" : "#374151"} 
                  strokeWidth={strokeWidth}
                  className="transition-all duration-200 cursor-pointer"
                  onMouseEnter={() => setHoveredPoint(p.name)}
                  onMouseLeave={() => setHoveredPoint(null)}
                />
                
                {/* Point label */}
                <text 
                  x={x} 
                  y={y - labelOffsetY} 
                  fontSize={fontSize} 
                  textAnchor="middle" 
                  fill={isBase ? "#f59e0b" : isHovered ? "#3b82f6" : "#374151"}
                  fontWeight={isBase ? "700" : isHovered ? "600" : "500"}
                  className="transition-all duration-200"
                >
                  {p.name.replace("Maple ", "").replace("Accessible ", "A.")}
                </text>
                
                {/* Hover tooltip */}
                {isHovered && (
                  <g>
                    <rect 
                      x={x - 45} 
                      y={y + baseRadius + 8} 
                      width={90} 
                      height={40} 
                      rx={4} 
                      fill="rgba(0,0,0,0.9)" 
                    />
                    <text 
                      x={x} 
                      y={y + baseRadius + 20} 
                      fontSize="8" 
                      textAnchor="middle" 
                      fill="white" 
                      fontWeight="600"
                    >
                      {p.hex}
                    </text>
                    <text 
                      x={x} 
                      y={y + baseRadius + 32} 
                      fontSize="7" 
                      textAnchor="middle" 
                      fill="#d1d5db"
                    >
                      H:{format(p.hsl.h,0)}° S:{format(p.hsl.s,0)}% L:{format(p.hsl.l,0)}%
                    </text>
                    <text 
                      x={x} 
                      y={y + baseRadius + 42} 
                      fontSize="7" 
                      textAnchor="middle" 
                      fill="#fbbf24"
                    >
                      ΔE: {format(p.dE)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          </g>
        </g>
      </svg>
      
      {/* Instructions */}
      <div className="mt-2 text-xs text-gray-500 text-center">
        📈 Mouse wheel: zoom • Click & drag: pan • Hover points for HSL details
      </div>
    </div>
  );
}

function ComparerTable({ base, items }) {
  return (
    <div className="space-y-4">
      {/* Mobile/tablet friendly cards */}
      <div className="block md:hidden space-y-3">
        {items.map((c) => (
          <div key={c.name} className="border border-neutral-200 rounded-lg p-3 bg-neutral-50">
            <div className="flex items-center gap-3 mb-2">
              <span className="inline-block h-5 w-5 rounded border border-neutral-300" style={{ backgroundColor: c.hex }} />
              <div className="min-w-0 flex-1">
                <div className="font-medium text-sm" title={c.name}>{c.name}</div>
                <div className="text-xs text-neutral-500 font-mono">{c.hex}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-neutral-600">ΔE76:</span>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{format(c.dE)}</span>
                  <SimilarityPill dE={c.dE} />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-600">Hue Δ:</span>
                <span className="font-medium">{format(c.hueDelta, 0)}°</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-600">Sat Δ:</span>
                <span className="font-medium">{format(c.sDelta, 1)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-600">Contrast:</span>
                <span className="font-medium">{format(c.wcagBlack, 1)}:1</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      
      {/* Desktop table */}
      <div className="hidden md:block">
        <div className="overflow-hidden border border-neutral-200 rounded-lg">
          <table className="w-full text-sm">
            <thead className="bg-neutral-100">
              <tr className="text-left text-neutral-700">
                <th className="py-3 px-4 font-medium">Color</th>
                <th className="py-3 px-4 font-medium">ΔE76</th>
                <th className="py-3 px-4 font-medium">Hue Δ</th>
                <th className="py-3 px-4 font-medium">Sat Δ</th>
                <th className="py-3 px-4 font-medium">Light Δ</th>
                <th className="py-3 px-4 font-medium">Contrast</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {items.map((c, index) => (
                <tr key={c.name} className={`hover:bg-neutral-50 ${index % 2 === 0 ? 'bg-white' : 'bg-neutral-25'}`}>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <span className="inline-block h-4 w-4 rounded border border-neutral-300" style={{ backgroundColor: c.hex }} />
                      <div className="min-w-0">
                        <div className="font-medium" title={c.name}>{c.name}</div>
                        <div className="text-xs text-neutral-500 font-mono">{c.hex}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <span className="font-medium tabular-nums">{format(c.dE)}</span>
                      <SimilarityPill dE={c.dE} />
                    </div>
                  </td>
                  <td className="py-3 px-4 tabular-nums font-medium">{format(c.hueDelta, 0)}°</td>
                  <td className="py-3 px-4 tabular-nums font-medium">{format(c.sDelta, 1)}</td>
                  <td className="py-3 px-4 tabular-nums font-medium">{format(c.lDelta, 1)}</td>
                  <td className="py-3 px-4 tabular-nums font-medium">{format(c.wcagBlack, 1)}:1</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      
      {/* Best match highlight */}
      {items.length > 0 && (
        <div className="rounded-lg bg-gradient-to-r from-emerald-50 to-blue-50 border border-emerald-200 p-4">
          <div className="flex items-center gap-2">
            <div className="h-3 w-3 rounded-full" style={{ backgroundColor: items[0].hex }}></div>
            <span className="text-sm">Best match to <span className="font-semibold">{base.name}</span>:</span>
            <span className="font-bold text-emerald-700">{items[0].name}</span>
            <span className="text-xs text-emerald-600 bg-emerald-100 px-2 py-1 rounded-full">ΔE {format(items[0].dE)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function SimilarityPill({ dE }) {
  let label = "Different";
  let cls = "bg-rose-100 text-rose-700";
  if (dE < 2) { label = "Near match"; cls = "bg-emerald-100 text-emerald-700"; }
  else if (dE < 6) { label = "Very close"; cls = "bg-lime-100 text-lime-700"; }
  else if (dE < 10) { label = "Close"; cls = "bg-amber-100 text-amber-800"; }
  return <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${cls}`}>{label}</span>;
}

function ExtractedColorCard({ color, colorIndex, lightingAdjustment, onSelect, onAdd, isSelected, onHover }) {
  const adjustedHex = lightingAdjustment !== 'none' 
    ? adjustForLighting(color.hex, lightingAdjustment)
    : color.hex;
  
  const textColor = suggestedTextColor(adjustedHex);
  
  return (
    <div 
      className={`rounded-lg border-2 transition-all duration-200 ${
        isSelected ? 'border-purple-400 ring-2 ring-purple-200' : 'border-purple-200 hover:border-purple-300'
      } bg-white overflow-hidden`}
      onMouseEnter={() => onHover(colorIndex)}
      onMouseLeave={() => onHover(null)}
    >
      <div 
        className="aspect-[4/3] flex items-center justify-center text-xs font-medium cursor-pointer relative"
        style={{ backgroundColor: adjustedHex, color: textColor }}
        onClick={onSelect}
      >
        <div className="bg-white bg-opacity-90 text-neutral-900 px-2 py-1 rounded text-center">
          <div className="font-mono text-[10px]">{adjustedHex}</div>
          {lightingAdjustment !== 'none' && (
            <div className="text-[9px] text-neutral-600">
              was {color.hex}
            </div>
          )}
        </div>
        {color.samplePoints && color.samplePoints.length > 0 && (
          <div className="absolute top-1 right-1 bg-white bg-opacity-80 rounded-full p-1">
            <svg className="w-3 h-3 text-purple-600" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
            </svg>
          </div>
        )}
      </div>
      <div className="p-2">
        <div className="text-[10px] text-purple-600 mb-1">
          {color.samplePoints?.length || 0} sample{color.samplePoints?.length !== 1 ? 's' : ''}
        </div>
        <button
          onClick={onAdd}
          className="w-full px-3 py-1 bg-purple-600 hover:bg-purple-700 text-white text-xs rounded transition-colors"
        >
          Add to Palette
        </button>
      </div>
    </div>
  );
}
