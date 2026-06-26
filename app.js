// Newton's Method Interactive Visualizer - app.js

document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const formulaInput = document.getElementById('input-formula');
    const mathPreviewEl = document.getElementById('math-preview');
    const inputX0 = document.getElementById('input-x0');
    const inputIterations = document.getElementById('input-iterations');
    const inputTolerance = document.getElementById('input-tolerance');
    const solverForm = document.getElementById('solver-form');
    const btnCalculate = document.getElementById('btn-calculate');
    
    // Status Banner Elements
    const statusBanner = document.getElementById('status-banner');
    const statusTitle = document.getElementById('status-title');
    const statusDesc = document.getElementById('status-desc');
    
    // Graph Canvas Elements
    const canvas = document.getElementById('graph-canvas');
    const ctx = canvas.getContext('2d');
    const btnZoomIn = document.getElementById('btn-zoom-in');
    const btnZoomOut = document.getElementById('btn-zoom-out');
    const btnResetView = document.getElementById('btn-reset-view');
    
    // Animation Controls
    const btnAnimPrev = document.getElementById('btn-anim-prev');
    const btnAnimNext = document.getElementById('btn-anim-next');
    const btnAnimPlay = document.getElementById('btn-anim-play');
    const animStepLabel = document.getElementById('anim-step-label');
    const playSvg = btnAnimPlay.querySelector('.play-svg');
    const pauseSvg = btnAnimPlay.querySelector('.pause-svg');
    
    // Table Elements
    const tableBody = document.getElementById('table-body');
    const syntaxItems = document.querySelectorAll('.syntax-item');
    const btnThemeToggle = document.getElementById('btn-theme-toggle');

    // State Variables
    let currentSolverResult = null;
    let compiledFunction = null;
    let playIntervalId = null;

    const graphState = {
        centerX: 0,
        centerY: 0,
        scaleX: 40,
        scaleY: 40,
        dragStart: null,
        isDragging: false,
        currentStep: -1, // -1 means show all steps
    };

    // --- Input Validation & Restriction ---
    // Restrict input field to English letters, numbers, and standard math symbols only
    formulaInput.addEventListener('input', (e) => {
        const start = e.target.selectionStart;
        const end = e.target.selectionEnd;
        const originalValue = e.target.value;
        
        // Remove Chinese characters, symbols, and anything except a-z, A-Z, 0-9, operators, dots, parens, spaces
        const sanitized = originalValue.replace(/[^a-zA-Z0-9+\-*/^.() ]/g, '');
        
        if (sanitized !== originalValue) {
            e.target.value = sanitized;
            // Retain cursor position
            const diff = originalValue.length - sanitized.length;
            e.target.setSelectionRange(start - diff, end - diff);
        }
        updateMathPreview(sanitized);
    });

    // Handle Quick Syntax Click
    syntaxItems.forEach(item => {
        item.addEventListener('click', () => {
            formulaInput.value = item.querySelector('code').textContent;
            updateMathPreview(formulaInput.value);
            triggerCalculation();
        });
    });

    function updateMathPreview(formula) {
        let preview = formula.trim();
        if (!preview) {
            mathPreviewEl.textContent = 'f(x) = ...';
            return;
        }
        preview = preview.replace(/\*\*/g, '^');
        preview = preview.replace(/\^2/g, '²');
        preview = preview.replace(/\^3/g, '³');
        preview = preview.replace(/\*/g, '×');
        mathPreviewEl.textContent = 'f(x) = ' + preview;
    }

    // --- Formula Compiler & Parser ---
    // Translates input formats (x^2, 2x, x**2, sin x) to valid JS code
    function compileFormula(formulaStr) {
        let expr = formulaStr.trim();
        if (!expr) return null;

        // 1. Convert caret ^ to **
        expr = expr.replace(/\^/g, '**');

        // 2. Convert standard trig/log space format (e.g. sin x -> sin(x), cos 2x -> cos(2x))
        expr = expr.replace(/\b(sin|cos|tan|log|exp|sqrt)\s+([x0-9.()\-+*\/]+)/gi, '$1($2)');

        // 3. Insert implicit multiplication for digit + letter (e.g. 2x -> 2*x)
        expr = expr.replace(/(\d+(?:\.\d+)?)\s*([a-zA-Z])/g, '$1*$2');

        // 4. Insert implicit multiplication for letter + digit (e.g. x2 -> x*2)
        expr = expr.replace(/([x])\s*(\d+)/gi, '$1*$2');

        // 5. Insert implicit multiplication for parentheses (e.g. (x+1)(x-1) -> (x+1)*(x-1))
        expr = expr.replace(/\)\s*\(/g, ')*(');

        // 6. Insert implicit multiplication for digit/letter before parenthesis (e.g. 2(x+1) -> 2*(x+1))
        expr = expr.replace(/(\d+(?:\.\d+)?)\s*\(/g, '$1*(');
        expr = expr.replace(/\b([x])\s*\(/gi, '$1*(');

        // 7. Map math constants & functions to JavaScript Math objects
        const mathMap = {
            'sin': 'Math.sin',
            'cos': 'Math.cos',
            'tan': 'Math.tan',
            'log': 'Math.log',
            'exp': 'Math.exp',
            'sqrt': 'Math.sqrt',
            'abs': 'Math.abs',
            'pi': 'Math.PI',
            'e': 'Math.E'
        };

        for (const key in mathMap) {
            const regex = new RegExp('\\b' + key + '\\b', 'gi');
            expr = expr.replace(regex, mathMap[key]);
        }

        try {
            // Build and test evaluate the function
            const compiled = new Function('x', `return (${expr});`);
            const testVal = compiled(1.5);
            if (isNaN(testVal) && expr.indexOf('x') === -1) {
                // If it evaluates to NaN on generic input and doesn't contain x, it might be invalid
                return null;
            }
            return compiled;
        } catch (err) {
            console.error("編譯公式錯誤:", err);
            return null;
        }
    }

    // Numerical derivative using high-precision central difference
    function getDerivative(f, x) {
        const h = 1e-7;
        return (f(x + h) - f(x - h)) / (2 * h);
    }

    // --- Newton's Method Solver ---
    function solveNewtonsMethod(f, x0, maxIter, tolerance) {
        let x = x0;
        const steps = [];
        let status = 'info';
        let statusTitle = '等待計算';
        let statusDesc = '';
        const visitedX = [x0];

        for (let i = 0; i < maxIter; i++) {
            const y = f(x);
            const dy = getDerivative(f, x);

            // 1. Check if values are NaN or Infinite
            if (isNaN(y) || !isFinite(y) || isNaN(dy) || !isFinite(dy)) {
                steps.push({ i, x, y, dy, xNext: NaN, error: NaN, status: 'Diverged (Overflow)' });
                status = 'error';
                statusTitle = '計算發散 (數值溢位)';
                statusDesc = `在第 ${i} 次迭代時，函數值或導數值溢位 (NaN 或 Infinity)。請檢查函數定義或初始值。`;
                break;
            }

            // 2. Check flat slope (derivative close to 0)
            if (Math.abs(dy) < 1e-12) {
                // Check if we already hit the root despite flat slope
                if (Math.abs(y) < tolerance) {
                    steps.push({ i, x, y, dy, xNext: x, error: 0, status: 'Converged' });
                    status = 'success';
                    statusTitle = '計算收斂';
                    statusDesc = `在第 ${i} 次迭代達到收斂，近似根為 ${x.toFixed(8)}。此時導數已非常平坦，但誤差在容許範圍內。`;
                    break;
                } else {
                    steps.push({ i, x, y, dy, xNext: NaN, error: NaN, status: 'Diverged (Flat Slope)' });
                    status = 'error';
                    statusTitle = '計算發散 (平坦斜率)';
                    statusDesc = `在第 ${i} 次迭代時，導數值為零或極小 (f'(x) = ${dy.toExponential(4)})，切線平行於 x 軸，無法繼續求解。`;
                    break;
                }
            }

            const xNext = x - y / dy;
            const error = Math.abs(xNext - x);

            // 3. Check overflow on next x
            if (isNaN(xNext) || !isFinite(xNext) || Math.abs(xNext) > 1e15) {
                steps.push({ i, x, y, dy, xNext, error, status: 'Diverged (Overflow)' });
                status = 'error';
                statusTitle = '計算發散 (數值溢位)';
                statusDesc = `計算出來的下一步近似值 ${xNext} 超出合理的數值範圍。`;
                break;
            }

            steps.push({ i, x, y, dy, xNext, error, status: 'Running' });

            // 4. Check for oscillation (cycle detection)
            let oscillationDetected = false;
            for (let k = 0; k < visitedX.length - 1; k++) {
                // If it returns to a previous value and error is not converging to 0
                if (Math.abs(xNext - visitedX[k]) < 1e-5 && error > tolerance) {
                    oscillationDetected = true;
                    break;
                }
            }

            if (oscillationDetected) {
                status = 'error';
                statusTitle = '計算發散 (週期振盪)';
                statusDesc = `檢測到週期性振盪！數值在 ${x.toFixed(6)} 與 ${xNext.toFixed(6)} 之間來回循環，無法收斂到單一解。`;
                steps[steps.length - 1].status = 'Diverged (Oscillation)';
                break;
            }

            visitedX.push(xNext);

            // 5. Check Convergence
            if (Math.abs(y) < tolerance && error < tolerance) {
                status = 'success';
                statusTitle = '計算收斂';
                statusDesc = `已收斂！在第 ${i + 1} 次迭代達到收斂，近似根為 ${xNext.toFixed(8)}，此時實際函數值 f(x) = ${y.toExponential(4)}。`;
                steps[steps.length - 1].status = 'Converged';
                break;
            }

            x = xNext;
        }

        // If completed all iterations without breaking or successfully converging
        if (status === 'info') {
            const lastStep = steps[steps.length - 1];
            if (lastStep && Math.abs(lastStep.y) < tolerance) {
                status = 'success';
                statusTitle = '計算收斂';
                statusDesc = `已完成規定的 ${maxIter} 次迭代，順利收斂至近似根 ${x.toFixed(8)}。`;
            } else {
                status = 'error';
                statusTitle = '計算未收斂 (次數限制)';
                statusDesc = `已完成全部 ${maxIter} 次迭代，但實際函數值 f(x) = ${lastStep ? lastStep.y.toExponential(4) : '未知'} 仍高於容許誤差 ${tolerance}。請增加迭代次數或調整初始值。`;
                if (steps.length > 0) {
                    steps[steps.length - 1].status = 'Not Converged';
                }
            }
        }

        return { steps, status, statusTitle, statusDesc };
    }

    // --- UI Renderers ---
    function renderStatus(status, title, desc) {
        statusBanner.className = `status-banner ${status}`;
        statusTitle.textContent = title;
        statusDesc.textContent = desc;
    }

    function renderTable(steps) {
        if (!steps || steps.length === 0) {
            tableBody.innerHTML = `<tr><td colspan="6" class="table-empty">無計算資料，請先點擊「開始計算」</td></tr>`;
            return;
        }

        tableBody.innerHTML = '';
        steps.forEach((step, idx) => {
            const tr = document.createElement('tr');
            tr.dataset.index = idx;
            
            // Format numbers nicely
            const formatNum = (val) => {
                if (isNaN(val)) return 'NaN';
                if (!isFinite(val)) return 'Infinity';
                if (Math.abs(val) < 1e-4 || Math.abs(val) > 1e4) {
                    return val.toExponential(6);
                }
                return val.toFixed(6);
            };

            const xVal = formatNum(step.x);
            const yVal = formatNum(step.y);
            const dyVal = formatNum(step.dy);
            const xNextVal = formatNum(step.xNext);
            const errVal = isNaN(step.error) ? 'N/A' : (step.error === 0 ? '0' : formatNum(step.error));

            tr.innerHTML = `
                <td>${idx + 1}</td>
                <td>${xVal}</td>
                <td>${yVal}</td>
                <td>${dyVal}</td>
                <td>${xNextVal}</td>
                <td>${errVal}</td>
            `;

            // Table Row click to focus graph step
            tr.addEventListener('click', () => {
                // Highlight row
                document.querySelectorAll('#iteration-table tbody tr').forEach(row => row.classList.remove('active-row'));
                tr.classList.add('active-row');
                
                // Set step
                graphState.currentStep = idx;
                updatePlayerLabel();
                drawGraph();
            });

            tableBody.appendChild(tr);
        });
    }

    function updatePlayerLabel() {
        if (graphState.currentStep === -1) {
            animStepLabel.textContent = '所有步驟';
        } else {
            animStepLabel.textContent = `步驟 ${graphState.currentStep + 1} / ${currentSolverResult.steps.length}`;
        }
    }

    // --- Canvas Graphing Logic ---
    function resizeCanvas() {
        // Handle high DPI screens
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.scale(dpr, dpr);
        
        drawGraph();
    }

    // Coordinate conversions
    function mathToScreen(mx, my, width, height) {
        const px = width / 2 + (mx - graphState.centerX) * graphState.scaleX;
        const py = height / 2 - (my - graphState.centerY) * graphState.scaleY;
        return { x: px, y: py };
    }

    function screenToMath(sx, sy, width, height) {
        const mx = graphState.centerX + (sx - width / 2) / graphState.scaleX;
        const my = graphState.centerY - (sy - height / 2) / graphState.scaleY;
        return { x: mx, y: my };
    }

    // Auto calculate bounds of iteration steps and adjust zoom/pan to fit
    function autoScaleViewport() {
        if (!currentSolverResult || currentSolverResult.steps.length === 0) {
            graphState.centerX = 0;
            graphState.centerY = 0;
            graphState.scaleX = 40;
            graphState.scaleY = 40;
            return;
        }

        const rect = canvas.getBoundingClientRect();
        const width = rect.width;
        const height = rect.height;
        const steps = currentSolverResult.steps;

        let minX = Infinity, maxX = -Infinity;
        let minY = Infinity, maxY = -Infinity;

        // Iterate steps to find bounds
        steps.forEach(step => {
            if (isFinite(step.x)) {
                minX = Math.min(minX, step.x);
                maxX = Math.max(maxX, step.x);
            }
            if (isFinite(step.y)) {
                minY = Math.min(minY, step.y);
                maxY = Math.max(maxY, step.y);
            }
            if (isFinite(step.xNext)) {
                minX = Math.min(minX, step.xNext);
                maxX = Math.max(maxX, step.xNext);
            }
        });

        // Ensure 0 is considered for Y bounds to show x-axis
        minY = Math.min(minY, 0);
        maxY = Math.max(maxY, 0);

        // Fallbacks
        const x0Val = parseFloat(inputX0.value) || 0;
        if (minX === Infinity || minX === maxX) {
            minX = x0Val - 2;
            maxX = x0Val + 2;
        }
        if (minY === Infinity || minY === maxY) {
            minY = -2;
            maxY = 2;
        }

        // Add 25% padding
        const padX = (maxX - minX) * 0.25 || 1;
        const padY = (maxY - minY) * 0.25 || 1;
        minX -= padX;
        maxX += padX;
        minY -= padY;
        maxY += padY;

        // Update centers
        graphState.centerX = (minX + maxX) / 2;
        graphState.centerY = (minY + maxY) / 2;

        // Compute fit scales
        let computedScaleX = width / (maxX - minX);
        let computedScaleY = height / (maxY - minY);

        // Enforce square proportions to prevent stretching functions
        const finalScale = Math.max(5, Math.min(10000, Math.min(computedScaleX, computedScaleY)));
        graphState.scaleX = finalScale;
        graphState.scaleY = finalScale;
    }

    // Grid interval selection
    function getGridStep(scale) {
        const minSpacing = 60; // minimum spacing in pixels
        const rawStep = minSpacing / scale;
        const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
        const ratio = rawStep / magnitude;
        
        let step;
        if (ratio < 1.5) step = 1;
        else if (ratio < 3.5) step = 2;
        else if (ratio < 7.5) step = 5;
        else step = 10;
        
        return step * magnitude;
    }

    function drawGraph() {
        if (!canvas.width || !canvas.height) return;

        const rect = canvas.getBoundingClientRect();
        const w = rect.width;
        const h = rect.height;

        // Clear canvas
        ctx.clearRect(0, 0, w, h);

        // Resolve colors based on current theme
        const isDark = document.body.getAttribute('data-theme') === 'dark';
        const colorGrid = isDark ? '#2e3a4e' : '#e2e8f0';
        const colorAxes = isDark ? '#64748b' : '#475569';
        const colorText = isDark ? '#94a3b8' : '#64748b';
        const colorFunc = '#2563eb';      // Blue
        const colorTangent = '#f59e0b';   // Amber
        const colorRoot = '#10b981';      // Emerald
        const colorDashes = isDark ? '#475569' : '#94a3b8';

        // 1. Draw Grid Lines & Labels
        const stepX = getGridStep(graphState.scaleX);
        const stepY = getGridStep(graphState.scaleY);

        const leftMath = screenToMath(0, 0, w, h).x;
        const rightMath = screenToMath(w, 0, w, h).x;
        const topMath = screenToMath(0, 0, w, h).y;
        const bottomMath = screenToMath(0, h, w, h).y;

        // Align starting grid line coordinates
        const startGridX = Math.floor(leftMath / stepX) * stepX;
        const startGridY = Math.floor(bottomMath / stepY) * stepY;

        ctx.strokeStyle = colorGrid;
        ctx.lineWidth = 1;
        ctx.fillStyle = colorText;
        ctx.font = '10px JetBrains Mono, sans-serif';

        // Vertical grid lines
        for (let gx = startGridX; gx <= rightMath; gx += stepX) {
            const screenPt = mathToScreen(gx, 0, w, h);
            
            // Draw grid line
            ctx.beginPath();
            ctx.moveTo(screenPt.x, 0);
            ctx.lineTo(screenPt.x, h);
            ctx.stroke();

            // Label x-axis values
            if (Math.abs(gx) > 1e-10) {
                const labelY = Math.max(15, Math.min(h - 10, mathToScreen(gx, 0, w, h).y + 15));
                ctx.fillText(parseFloat(gx.toFixed(6)).toString(), screenPt.x + 4, labelY);
            }
        }

        // Horizontal grid lines
        for (let gy = startGridY; gy <= topMath; gy += stepY) {
            const screenPt = mathToScreen(0, gy, w, h);

            // Draw grid line
            ctx.beginPath();
            ctx.moveTo(0, screenPt.y);
            ctx.lineTo(w, screenPt.y);
            ctx.stroke();

            // Label y-axis values
            if (Math.abs(gy) > 1e-10) {
                const labelX = Math.max(5, Math.min(w - 35, mathToScreen(0, gy, w, h).x + 5));
                ctx.fillText(parseFloat(gy.toFixed(6)).toString(), labelX, screenPt.y - 4);
            }
        }

        // 2. Draw Axes
        const origin = mathToScreen(0, 0, w, h);
        ctx.strokeStyle = colorAxes;
        ctx.lineWidth = 2;

        // X-Axis
        ctx.beginPath();
        ctx.moveTo(0, origin.y);
        ctx.lineTo(w, origin.y);
        ctx.stroke();

        // Y-Axis
        ctx.beginPath();
        ctx.moveTo(origin.x, 0);
        ctx.lineTo(origin.x, h);
        ctx.stroke();

        // Origin Label
        ctx.fillText('0', origin.x - 12, origin.y + 14);

        // 3. Plot Function f(x)
        if (compiledFunction) {
            ctx.beginPath();
            let isDrawing = false;

            for (let px = 0; px < w; px++) {
                const mx = screenToMath(px, 0, w, h).x;
                try {
                    const my = compiledFunction(mx);
                    if (isNaN(my) || !isFinite(my)) {
                        isDrawing = false;
                        continue;
                    }
                    const screenPt = mathToScreen(mx, my, w, h);
                    
                    // Cap coordinate drawing to prevent visual line wrap glitches
                    if (screenPt.y < -h || screenPt.y > 2 * h) {
                        isDrawing = false;
                        continue;
                    }

                    if (!isDrawing) {
                        ctx.moveTo(px, screenPt.y);
                        isDrawing = true;
                    } else {
                        ctx.lineTo(px, screenPt.y);
                    }
                } catch (e) {
                    isDrawing = false;
                }
            }
            ctx.strokeStyle = colorFunc;
            ctx.lineWidth = 2.5;
            ctx.stroke();
        }

        // 4. Draw Iteration Steps & Tangents
        if (currentSolverResult && currentSolverResult.steps.length > 0) {
            const steps = currentSolverResult.steps;
            
            steps.forEach((step, idx) => {
                // If in single-step view mode, hide other steps
                if (graphState.currentStep !== -1 && graphState.currentStep !== idx) {
                    return;
                }

                const isHighlighted = (graphState.currentStep === idx) || 
                                      (graphState.currentStep === -1 && idx === steps.length - 1);

                const ptXn = mathToScreen(step.x, 0, w, h);
                const ptFxn = mathToScreen(step.x, step.y, w, h);

                // A. Vertical projection: Dotted line from x_n to (x_n, f(x_n))
                ctx.beginPath();
                ctx.setLineDash([4, 4]);
                ctx.moveTo(ptXn.x, ptXn.y);
                ctx.lineTo(ptFxn.x, ptFxn.y);
                ctx.strokeStyle = colorDashes;
                ctx.lineWidth = isHighlighted ? 2 : 1;
                ctx.stroke();
                ctx.setLineDash([]); // Reset dashed state

                // B. Tangent line from (x_n, f(x_n)) to (x_{n+1}, 0)
                if (!isNaN(step.xNext)) {
                    const ptXnPlus1 = mathToScreen(step.xNext, 0, w, h);
                    
                    // Draw actual tangent segment
                    ctx.beginPath();
                    ctx.moveTo(ptFxn.x, ptFxn.y);
                    ctx.lineTo(ptXnPlus1.x, ptXnPlus1.y);
                    ctx.strokeStyle = colorTangent;
                    ctx.lineWidth = isHighlighted ? 3 : 1.5;
                    ctx.stroke();

                    // Optional: Draw extended tangent lines beyond the segment for visual flair
                    if (isHighlighted) {
                        ctx.beginPath();
                        ctx.setLineDash([2, 3]);
                        // Extend a bit back
                        const dx = step.xNext - step.x;
                        const ptExtendBack = mathToScreen(step.x - dx * 0.5, step.y - (step.y * -0.5), w, h);
                        ctx.moveTo(ptFxn.x, ptFxn.y);
                        ctx.lineTo(ptExtendBack.x, ptExtendBack.y);
                        ctx.strokeStyle = colorTangent;
                        ctx.lineWidth = 1;
                        ctx.stroke();
                        ctx.setLineDash([]);
                    }

                    // C. Root Point: Dot at x_{n+1}
                    ctx.beginPath();
                    ctx.arc(ptXnPlus1.x, ptXnPlus1.y, isHighlighted ? 6 : 4, 0, 2 * Math.PI);
                    ctx.fillStyle = colorRoot;
                    ctx.fill();
                    ctx.strokeStyle = '#ffffff';
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                }

                // D. Plot point on function curve: Dot at (x_n, f(x_n))
                ctx.beginPath();
                ctx.arc(ptFxn.x, ptFxn.y, isHighlighted ? 6 : 4.5, 0, 2 * Math.PI);
                ctx.fillStyle = isHighlighted ? colorTangent : colorFunc;
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.5;
                ctx.stroke();
                
                // Add minor coordinate labels if highlighted
                if (isHighlighted) {
                    ctx.fillStyle = colorText;
                    ctx.font = '10px JetBrains Mono, sans-serif';
                    ctx.fillText(`x_${idx}=${step.x.toFixed(4)}`, ptXn.x + 8, ptXn.y - 8);
                    ctx.fillText(`f(x_${idx})=${step.y.toFixed(4)}`, ptFxn.x + 8, ptFxn.y - 8);
                }
            });
        }
    }

    // --- Interactive Zoom / Pan Action Listeners ---
    // Drag Pan
    canvas.addEventListener('mousedown', (e) => {
        graphState.isDragging = true;
        graphState.dragStart = { x: e.clientX, y: e.clientY };
    });

    canvas.addEventListener('mousemove', (e) => {
        if (!graphState.isDragging) return;
        const dx = e.clientX - graphState.dragStart.x;
        const dy = e.clientY - graphState.dragStart.y;

        const rect = canvas.getBoundingClientRect();
        graphState.centerX -= dx / graphState.scaleX;
        graphState.centerY += dy / graphState.scaleY;

        graphState.dragStart = { x: e.clientX, y: e.clientY };
        drawGraph();
    });

    window.addEventListener('mouseup', () => {
        graphState.isDragging = false;
    });

    // Scroll Wheel Zoom
    canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        // Zoom centered around the mouse pointer
        const mathPt = screenToMath(mouseX, mouseY, rect.width, rect.height);
        const zoomFactor = e.deltaY < 0 ? 1.15 : 1 / 1.15;

        graphState.scaleX *= zoomFactor;
        graphState.scaleY *= zoomFactor;

        // Boundary constraint
        graphState.scaleX = Math.max(2, Math.min(20000, graphState.scaleX));
        graphState.scaleY = Math.max(2, Math.min(20000, graphState.scaleY));

        // Adjust centers to hold mouse coordinate persistent
        graphState.centerX = mathPt.x - (mouseX - rect.width / 2) / graphState.scaleX;
        graphState.centerY = mathPt.y + (mouseY - rect.height / 2) / graphState.scaleY;

        drawGraph();
    });

    // Zoom Buttons
    btnZoomIn.addEventListener('click', () => {
        graphState.scaleX *= 1.3;
        graphState.scaleY *= 1.3;
        drawGraph();
    });

    btnZoomOut.addEventListener('click', () => {
        graphState.scaleX /= 1.3;
        graphState.scaleY /= 1.3;
        drawGraph();
    });

    btnResetView.addEventListener('click', () => {
        autoScaleViewport();
        drawGraph();
    });

    // --- Animation Logic (Playback Controller) ---
    btnAnimPrev.addEventListener('click', () => {
        stopPlayback();
        if (!currentSolverResult) return;
        
        const total = currentSolverResult.steps.length;
        if (graphState.currentStep === -1) {
            graphState.currentStep = total - 1;
        } else if (graphState.currentStep === 0) {
            graphState.currentStep = -1; // wrap back to "all steps"
        } else {
            graphState.currentStep--;
        }
        
        syncTableRowSelection();
        updatePlayerLabel();
        drawGraph();
    });

    btnAnimNext.addEventListener('click', () => {
        stopPlayback();
        advanceStep();
    });

    function advanceStep() {
        if (!currentSolverResult) return;
        const total = currentSolverResult.steps.length;
        if (graphState.currentStep === total - 1) {
            graphState.currentStep = -1; // wrap back to "all steps"
        } else {
            graphState.currentStep++;
        }
        
        syncTableRowSelection();
        updatePlayerLabel();
        drawGraph();
    }

    function syncTableRowSelection() {
        document.querySelectorAll('#iteration-table tbody tr').forEach(row => row.classList.remove('active-row'));
        if (graphState.currentStep !== -1) {
            const activeRow = document.querySelector(`#iteration-table tbody tr[data-index="${graphState.currentStep}"]`);
            if (activeRow) {
                activeRow.classList.add('active-row');
                // Scroll row into view if needed
                activeRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }
        }
    }

    btnAnimPlay.addEventListener('click', () => {
        if (playIntervalId) {
            stopPlayback();
        } else {
            startPlayback();
        }
    });

    function startPlayback() {
        if (!currentSolverResult || currentSolverResult.steps.length === 0) return;
        playSvg.classList.add('hidden');
        pauseSvg.classList.remove('hidden');
        
        // If current view shows "all steps", reset to step 0 to start clean loop
        if (graphState.currentStep === -1) {
            graphState.currentStep = 0;
            syncTableRowSelection();
            updatePlayerLabel();
            drawGraph();
        }
        
        playIntervalId = setInterval(() => {
            advanceStep();
        }, 1200);
    }

    function stopPlayback() {
        if (playIntervalId) {
            clearInterval(playIntervalId);
            playIntervalId = null;
            playSvg.classList.remove('hidden');
            pauseSvg.classList.add('hidden');
        }
    }

    // --- Main Calculation Handler ---
    function triggerCalculation() {
        stopPlayback();
        const formula = formulaInput.value;
        const x0 = parseFloat(inputX0.value);
        const iterations = parseInt(inputIterations.value);
        const toleranceStr = inputTolerance.value.trim() || '1e-6';
        const tolerance = parseFloat(toleranceStr);

        if (isNaN(x0)) {
            renderStatus('error', '輸入數值錯誤', '起始點 x₀ 必須為有效數字。');
            return;
        }
        if (isNaN(iterations) || iterations < 1) {
            renderStatus('error', '輸入數值錯誤', '迭代次數 n 必須是至少為 1 的正整數。');
            return;
        }
        if (isNaN(tolerance) || tolerance <= 0) {
            renderStatus('error', '輸入數值錯誤', '容許誤差 ε 必須為大於 0 的正數。');
            return;
        }

        compiledFunction = compileFormula(formula);
        if (!compiledFunction) {
            renderStatus('error', '函數解析錯誤', '無法解析您輸入的函數公式。請確保語法正確 (僅限英文、數字與基本算子)，例如: x**2 - 2 或 sin(x) - 0.5。');
            compiledFunction = null;
            renderTable([]);
            currentSolverResult = null;
            drawGraph();
            return;
        }

        // Run Solver
        currentSolverResult = solveNewtonsMethod(compiledFunction, x0, iterations, tolerance);
        
        // Update UI
        renderStatus(
            currentSolverResult.status, 
            currentSolverResult.statusTitle, 
            currentSolverResult.statusDesc
        );
        renderTable(currentSolverResult.steps);
        
        // Reset playback selection state to "all steps"
        graphState.currentStep = -1;
        updatePlayerLabel();

        // Autoscale graph viewport and render
        autoScaleViewport();
        drawGraph();
    }

    // Handle Form Submit
    solverForm.addEventListener('submit', (e) => {
        e.preventDefault();
        triggerCalculation();
    });

    // Window Resize Event
    window.addEventListener('resize', resizeCanvas);

    // --- Theme Switcher (Dark / Light Mode) ---
    btnThemeToggle.addEventListener('click', () => {
        const currentTheme = document.body.getAttribute('data-theme');
        const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
        
        document.body.setAttribute('data-theme', nextTheme);
        
        // Update button appearance/shadow mode
        if (nextTheme === 'dark') {
            btnThemeToggle.innerHTML = `<svg class="moon-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
        } else {
            btnThemeToggle.innerHTML = `<svg class="sun-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
        }

        drawGraph();
    });

    // --- Initial Startup ---
    resizeCanvas();
    updateMathPreview(formulaInput.value);
    triggerCalculation();
});
