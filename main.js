document.addEventListener('DOMContentLoaded', () => {
    const chartContainer = document.getElementById('chart-container');
    const btnDay = document.getElementById('btn-day');
    const btnWeek = document.getElementById('btn-week');
    const btnProject = document.getElementById('btn-project');

    const btnNew = document.getElementById('btn-new');
    const btnSave = document.getElementById('btn-save');
    const btnLoad = document.getElementById('btn-load');
    const inputLoad = document.getElementById('input-load');
    const btnCsv = document.getElementById('btn-csv');
    const btnSvg = document.getElementById('btn-svg');
    const btnPng = document.getElementById('btn-png');
    const projectName = document.getElementById('project-name');
    const btnIncrease = document.getElementById('font-increase');
    const btnDecrease = document.getElementById('font-decrease');

    let currentUnit = 'week';
    let zoomScale = 1.0; 
    let fontScale = 1.0; 
    let showTodayLine = true; 
    const svgNS = "http://www.w3.org/2000/svg";
    let domainWidth = 140; 
    const headerRowHeight = 25;

    let tasks = []; 
    let previewTask = null; 
    let selectedTaskId = null; 
    let selectedDependencyId = null; // for 118-120
    let dependencies = []; 

    let isCreatingTask = false;
    let dragStartPos = null; 
    let dragLaneIdx = -1;

    let isDraggingLane = false;
    let dragStartLaneIdx = -1;
    let dragLaneMouseY = -1;

    let resizingTaskId = null;
    let isResizingTask = false;
    let resizeType = null; 

    let isMovingTask = false;
    let movingTaskId = null;
    let moveStartMouseX = 0;
    let moveStartMouseY = 0;
    let moveStartTaskDate = null;
    let moveStartLaneId = null;

    let isResizingDomain = false;
    let domainResizeStartX = 0;
    let originalDomainWidth = 0;

    let startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    startDate.setDate(startDate.getDate() - 180); // Start further back to allow centering today (4.8)

    const lanes = [
        { id: 1, name: 'ドメイン A' },
        { id: 2, name: 'ドメイン B' },
        { id: 3, name: 'ドメイン C' },
        { id: 4, name: 'ドメイン D' }
    ];

    function calculateMinDomainWidth() {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        ctx.font = `600 ${11 * fontScale}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
        let maxW = 100;
        lanes.forEach(l => {
            const w = ctx.measureText(l.name).width + 60; 
            if (w > maxW) maxW = w;
        });
        return maxW;
    }

    function getDisplayRange() {
        if (currentUnit !== 'project' || tasks.length === 0) {
            return { s: startDate, totalDays: 730 };
        }
        let minS = new Date(tasks[0].start);
        let maxE = new Date(tasks[0].end);
        tasks.forEach(t => {
            if (t.start < minS) minS = new Date(t.start);
            if (t.end > maxE) maxE = new Date(t.end);
        });
        minS.setDate(minS.getDate() - 5);
        maxE.setDate(maxE.getDate() + 5);
        const totalDays = Math.max(7, Math.ceil((maxE - minS) / 86400000));
        return { s: minS, totalDays };
    }

    function getBaseDate() {
        return currentUnit === 'project' ? getDisplayRange().s : startDate;
    }

    function updateLanePositions() {
        const rowsToShow = currentUnit === 'day' ? 4 : 3;
        const totalHeaderHeight = headerRowHeight * rowsToShow;
        let currentY = totalHeaderHeight;
        lanes.forEach(lane => {
            const hasSameLaneDep = dependencies.some(dep => {
                const f = tasks.find(t => t.id === dep.from);
                const t = tasks.find(t => t.id === dep.to);
                return f && f.laneId == lane.id && t && t.laneId == lane.id;
            });
            lane.height = hasSameLaneDep ? 120 : 60; // Slightly more height for margin
            lane.y = currentY;
            currentY += lane.height;
        });
        return currentY;
    }

    function getTaskY(task) {
        if (!task) return 0;
        const lane = lanes.find(l => l.id === task.laneId);
        if (!lane) return 0;
        const margin = 10; // 2.2.1.1.4.1.2 margin
        if (lane.height === 120) {
            const isTarget = task.id && dependencies.some(dep => {
                const f = tasks.find(t => t.id === dep.from);
                return dep.to === task.id && f && f.laneId == task.laneId;
            });
            return lane.y + (isTarget ? 70 : 10);
        }
        return lane.y + 10;
    }

    function getTaskGeometry(taskStart, taskEnd) {
        const containerWidth = chartContainer.clientWidth || 800;
        const baseMD = getBaseDate();
        const diffDaysStart = (taskStart.getTime() - baseMD.getTime()) / 86400000;
        const diffDaysEnd = (taskEnd.getTime() - baseMD.getTime()) / 86400000;
        
        let cWidth = 40 * zoomScale;
        let scale = 1;
        
        if (currentUnit === 'week') {
            cWidth = 80 * zoomScale;
            scale = 1/7;
        } else if (currentUnit === 'project') {
            const range = getDisplayRange();
            cWidth = Math.max((containerWidth - domainWidth - 40) / range.totalDays, 4);
            scale = 1;
        }
        
        const x = domainWidth + diffDaysStart * cWidth * scale;
        const w = (diffDaysEnd - diffDaysStart + (currentUnit === 'day' ? 1 : 1)) * cWidth * scale;
        return { x, w, cWidth, scale };
    }

    function createChartSVG(totalContentHeight) {
        const svg = document.createElementNS(svgNS, "svg");
        const scrollLeft = chartContainer.scrollLeft;
        const rowsToShow = currentUnit === 'day' ? 4 : 3;
        const totalHeaderHeight = headerRowHeight * rowsToShow;
        const containerWidth = chartContainer.clientWidth || 800;
        const containerHeight = chartContainer.clientHeight || 400;
        const range = getDisplayRange();
        const baseMD = getBaseDate();
        const daysToDisplay = currentUnit === 'project' ? range.totalDays : 730; // 2 years to allow scrolling (4.8)

        let cellWidth = 40 * zoomScale;
        if (currentUnit === 'week') cellWidth = 80 * zoomScale;
        else if (currentUnit === 'project') cellWidth = Math.max((containerWidth - domainWidth - 40) / daysToDisplay, 4);

        const totalCells = currentUnit === 'week' ? Math.ceil(daysToDisplay / 7) : daysToDisplay;
        const width = domainWidth + (totalCells * (currentUnit === 'week' ? cellWidth : cellWidth)); 
        const height = Math.max(containerHeight - 20, totalContentHeight);
        
        svg.setAttribute("width", width); svg.setAttribute("height", height);
        svg.style.minWidth = "100%";

        const defs = document.createElementNS(svgNS, "defs");
        const clip = document.createElementNS(svgNS, "clipPath"); clip.setAttribute("id", "chart-clip");
        const clipR = document.createElementNS(svgNS, "rect");
        clipR.setAttribute("x", domainWidth); clipR.setAttribute("y", totalHeaderHeight);
        clipR.setAttribute("width", width - domainWidth); clipR.setAttribute("height", height - totalHeaderHeight);
        clip.appendChild(clipR); defs.appendChild(clip);
        
        // Shadow Filter
        const filter = document.createElementNS(svgNS, "filter"); filter.setAttribute("id", "drop-shadow");
        filter.setAttribute("height", "130%");
        const blur = document.createElementNS(svgNS, "feGaussianBlur"); blur.setAttribute("in", "SourceAlpha"); blur.setAttribute("stdDeviation", "2");
        const offset = document.createElementNS(svgNS, "feOffset"); offset.setAttribute("dx", "1"); offset.setAttribute("dy", "1"); offset.setAttribute("result", "offsetblur");
        const flood = document.createElementNS(svgNS, "feFlood"); flood.setAttribute("flood-color", "rgba(0,0,0,0.15)");
        const composite = document.createElementNS(svgNS, "feComposite"); composite.setAttribute("in2", "offsetblur"); composite.setAttribute("operator", "in");
        const merge = document.createElementNS(svgNS, "feMerge");
        const merge1 = document.createElementNS(svgNS, "feMergeNode"); const merge2 = document.createElementNS(svgNS, "feMergeNode"); merge2.setAttribute("in", "SourceGraphic");
        merge.appendChild(merge1); merge.appendChild(merge2);
        filter.appendChild(blur); filter.appendChild(offset); filter.appendChild(flood); filter.appendChild(flood); filter.appendChild(composite); filter.appendChild(merge);
        defs.appendChild(filter);
        
        svg.appendChild(defs);

        const gridLayer = document.createElementNS(svgNS, "g"); svg.appendChild(gridLayer);
        const taskLayer = document.createElementNS(svgNS, "g"); taskLayer.setAttribute("clip-path", "url(#chart-clip)"); svg.appendChild(taskLayer);
        const overlayLayer = document.createElementNS(svgNS, "g"); svg.appendChild(overlayLayer);

        // Header Backgrounds
        for(let i=0; i<rowsToShow; i++) {
            const r = document.createElementNS(svgNS, "rect");
            r.setAttribute("x", "0"); r.setAttribute("y", i * headerRowHeight);
            r.setAttribute("width", width); r.setAttribute("height", headerRowHeight);
            r.setAttribute("fill", i % 2 === 0 ? "#f8fafc" : "#ffffff"); r.setAttribute("stroke", "#e2e8f0");
            r.setAttribute("pointer-events", "none");
            svg.appendChild(r);
            const t = document.createElementNS(svgNS, "text");
            t.setAttribute("x", "10"); t.setAttribute("y", (i * headerRowHeight) + 17);
            t.setAttribute("fill", "#64748b"); t.setAttribute("font-size", "11px");
            t.setAttribute("pointer-events", "none");
            t.textContent = ["年", "月", "週", "日"][i];
            svg.appendChild(t);
        }

        // 2.2.1.1.1.1.1 - 2.2.1.1.1.1.3 Merged Headers
        function drawMergedHeader(rowIdx, type) {
            let startIdx = 0;
            while (startIdx < daysToDisplay) {
                const startD = new Date(baseMD); startD.setDate(baseMD.getDate() + startIdx);
                let endIdx = startIdx;
                while (endIdx < daysToDisplay - 1) {
                    const nextD = new Date(baseMD); nextD.setDate(baseMD.getDate() + endIdx + 1);
                    let isSame = false;
                    if (type === 'year') isSame = nextD.getFullYear() === startD.getFullYear();
                    else if (type === 'month') isSame = nextD.getMonth() === startD.getMonth() && nextD.getFullYear() === startD.getFullYear();
                    else if (type === 'week') isSame = getWeekNumber(nextD) === getWeekNumber(startD) && nextD.getFullYear() === startD.getFullYear();
                    if (!isSame) break;
                    endIdx++;
                }
                
                const cW = (currentUnit === 'project' ? cellWidth : (currentUnit === 'week' ? cellWidth/7 : cellWidth));
                const x = domainWidth + startIdx * cW;
                const w = (endIdx - startIdx + 1) * cW;
                
                if (w > 0) {
                    const line = document.createElementNS(svgNS, "line");
                    line.setAttribute("x1", x); line.setAttribute("y1", rowIdx * headerRowHeight);
                    line.setAttribute("x2", x); line.setAttribute("y2", (rowIdx + 1) * headerRowHeight);
                    line.setAttribute("stroke", "#e2e8f0"); svg.appendChild(line);

                    const txt = document.createElementNS(svgNS, "text");
                    txt.setAttribute("x", x + 5); txt.setAttribute("y", rowIdx * headerRowHeight + 17);
                    txt.setAttribute("fill", rowIdx < 2 ? "#1e293b" : "#64748b");
                    txt.setAttribute("font-size", (11 * fontScale) + "px");
                    if (rowIdx < 1) txt.setAttribute("font-weight", "600");
                    
                    if (type === 'year') txt.textContent = `${startD.getFullYear()}年`;
                    else if (type === 'month') txt.textContent = `${startD.getMonth() + 1}月`;
                    else if (type === 'week') txt.textContent = `CW${getWeekNumber(startD)}`;
                    txt.setAttribute("pointer-events", "none");
                    if (w > txt.textContent.length * 8) svg.appendChild(txt);
                }
                startIdx = endIdx + 1;
            }
        }
        drawMergedHeader(0, 'year');
        drawMergedHeader(1, 'month');
        drawMergedHeader(2, 'week');

        if (currentUnit === 'day') {
            for (let i = 0; i < daysToDisplay; i++) {
                const x = domainWidth + (i * cellWidth);
                const d = new Date(baseMD); d.setDate(baseMD.getDate() + i);
                const tD = document.createElementNS(svgNS, "text");
                tD.setAttribute("x", x + cellWidth/2); tD.setAttribute("y", headerRowHeight * 3 + 17);
                tD.setAttribute("text-anchor", "middle"); tD.setAttribute("fill", "#64748b");
                tD.setAttribute("font-size", (11 * fontScale) + "px"); tD.textContent = d.getDate();
                tD.setAttribute("pointer-events", "none");
                svg.appendChild(tD);
                const line = document.createElementNS(svgNS, "line");
                line.setAttribute("x1", x); line.setAttribute("y1", headerRowHeight * 3);
                line.setAttribute("x2", x); line.setAttribute("y2", headerRowHeight * 4);
                line.setAttribute("stroke", "#e2e8f0"); 
                line.setAttribute("pointer-events", "none");
                svg.appendChild(line);
            }
        }

        // Grid Background lines & Weekend Grayout (4.6)
        const totalUnits = currentUnit === 'week' ? Math.ceil(daysToDisplay / 7) : daysToDisplay;
        for (let i = 0; i <= totalUnits; i++) {
            const x = domainWidth + (i * cellWidth);
            
            // Weekend Grayout (only in day or week view)
            if (currentUnit !== 'project') {
                const d = new Date(baseMD);
                d.setDate(baseMD.getDate() + (currentUnit === 'week' ? i * 7 : i));
                const day = d.getDay();
                if (currentUnit === 'day' && (day === 0 || day === 6)) {
                    const bg = document.createElementNS(svgNS, "rect");
                    bg.setAttribute("x", x); bg.setAttribute("y", totalHeaderHeight);
                    bg.setAttribute("width", cellWidth); bg.setAttribute("height", height - totalHeaderHeight);
                    bg.setAttribute("fill", "#f1f5f9"); bg.setAttribute("opacity", "0.5");
                    gridLayer.appendChild(bg);
                }
            }

            const line = document.createElementNS(svgNS, "line");
            line.setAttribute("x1", x); line.setAttribute("y1", totalHeaderHeight);
            line.setAttribute("x2", x); line.setAttribute("y2", height);
            line.setAttribute("stroke", "#f1f5f9"); gridLayer.appendChild(line);
        }

        // Lanes
        lanes.forEach((lane, idx) => {
            const lY = lane.y, lH = lane.height;
            if (idx % 2 !== 0) {
                const bg = document.createElementNS(svgNS, "rect");
                bg.setAttribute("x", domainWidth); bg.setAttribute("y", lY);
                bg.setAttribute("width", width - domainWidth); bg.setAttribute("height", lH);
                bg.setAttribute("fill", "#f8fafc"); gridLayer.appendChild(bg);
            }
            const sep = document.createElementNS(svgNS, "line");
            sep.setAttribute("x1", "0"); sep.setAttribute("y1", lY + lH);
            sep.setAttribute("x2", width); sep.setAttribute("y2", lY + lH);
            sep.setAttribute("stroke", "#e2e8f0"); gridLayer.appendChild(sep);
        });

        // Dependencies (107, 113, 116, 118-120)
        dependencies.forEach((dep, dIdx) => {
            const fT = tasks.find(t => t.id === dep.from);
            const tT = tasks.find(t => t.id === dep.to);
            if (!fT || !tT) return;
            const fG = getTaskGeometry(fT.start, fT.end), tG = getTaskGeometry(tT.start, tT.end);
            const sX = fG.x + fG.w, sY = getTaskY(fT) + 20;
            const eX = tG.x, eY = getTaskY(tT) + 20;
            const isSel = (selectedDependencyId === dIdx);
            const fLIdx = lanes.findIndex(l => l.id === fT.laneId);
            const tLIdx = lanes.findIndex(l => l.id === tT.laneId);
            const isF = (fLIdx !== tLIdx);
            const sepY_base = isF ? (fLIdx < tLIdx ? lanes[fLIdx].y + lanes[fLIdx].height : lanes[fLIdx].y) : (getTaskY(fT) + 50);
            
            // Stagger multiple lines to avoid overlap (7.10)
            const dOff = (dIdx % 6) * 4;
            const yOff = ((dIdx % 3) - 1) * 3;
            const sepY = sepY_base + yOff;

            let vX1 = sX + 15 + dOff;
            let vX2 = eX - 15 - dOff;
            
            // If vX2 is too close to source or target, try to find a gap (7.5)
            const checkBlocked = (x, minL, maxL) => {
                for(let i=minL; i<=maxL; i++) {
                    const lT = tasks.filter(t => t.laneId === lanes[i].id);
                    for(let tk of lT) {
                        if(tk.id === fT.id || tk.id === tT.id) continue;
                        const g = getTaskGeometry(tk.start, tk.end);
                        if(x > g.x - 5 && x < g.x + g.w + 5) return true;
                    }
                }
                return false;
            };

            const minL = Math.min(fLIdx, tLIdx); const maxL = Math.max(fLIdx, tLIdx);
            if (checkBlocked(vX1, minL, maxL)) {
                for(let off=25; off<100; off+=10) { if(!checkBlocked(sX+off+dOff, minL, maxL)) { vX1 = sX+off+dOff; break; } }
            }
            if (checkBlocked(vX2, minL, maxL)) {
                for(let off=25; off<100; off+=10) { if(!checkBlocked(eX-off-dOff, minL, maxL)) { vX2 = eX-off-dOff; break; } }
            }

            const p = document.createElementNS(svgNS, "path");
            const cr = 8; const dy1 = (sepY > sY ? 1 : -1); const dy2 = (eY > sepY ? 1 : -1);
            const dx = (vX2 > vX1 ? 1 : -1);
            
            // 4-corner Gutter Routing (119: Pass between tasks)
            let d = `M ${sX} ${sY} H ${vX1 - cr} Q ${vX1} ${sY}, ${vX1} ${sY + cr * dy1} `;
            d += `V ${sepY - cr * dy1} Q ${vX1} ${sepY}, ${vX1 + cr * dx} ${sepY} `;
            d += `H ${vX2 - cr * dx} Q ${vX2} ${sepY}, ${vX2} ${sepY + cr * dy2} `;
            d += `V ${eY - cr * dy2} Q ${vX2} ${eY}, ${vX2 + cr} ${eY} L ${eX} ${eY}`;

            p.setAttribute("d", d); p.setAttribute("fill", "none");
            p.setAttribute("stroke", isSel ? "#edb268" : "#94a3b8"); 
            p.setAttribute("stroke-width", isSel ? "3" : "1.2");
            p.setAttribute("opacity", isSel ? "1.0" : "0.5"); // 107
            p.style.cursor = "pointer";
            p.addEventListener("mousedown", (e) => { e.stopPropagation(); selectedDependencyId = dIdx; selectedTaskId = null; drawChart(); });
            p.addEventListener("dblclick", (e) => { e.stopPropagation(); });
            taskLayer.appendChild(p);

            const ar = document.createElementNS(svgNS, "path");
            ar.setAttribute("d", `M ${eX-6} ${eY-4} L ${eX} ${eY} L ${eX-6} ${eY+4} Z`);
            ar.setAttribute("fill", isSel ? "#edb268" : "#94a3b8"); taskLayer.appendChild(ar);
        });

        // Tasks
        const renderList = previewTask ? [...tasks, previewTask] : tasks;
        renderList.forEach(task => {
            const lane = lanes.find(l => l.id === task.laneId);
            if (!lane) return;
            const tY = getTaskY(task), geom = getTaskGeometry(task.start, task.end);
            const tX = geom.x, tW = geom.w;
            const isM = (task.start.getTime() === task.end.getTime());
            const isP = (task === previewTask);

            let mainShape = null;
            if (isM && !isP) {
                mainShape = document.createElementNS(svgNS, "g");
                const cx = tX + 2, cy = tY + 20, s = 15;
                const dP = document.createElementNS(svgNS, "path");
                dP.setAttribute("d", `M ${cx} ${cy-s} L ${cx+s} ${cy} L ${cx} ${cy+s} L ${cx-s} ${cy} Z`);
                dP.setAttribute("fill", "#177196"); dP.setAttribute("stroke", "white"); dP.setAttribute("stroke-width", "1");
                mainShape.appendChild(dP);
                const hit = document.createElementNS(svgNS, "rect");
                hit.setAttribute("x", cx - s - 5); hit.setAttribute("y", cy - s - 5); hit.setAttribute("width", s * 2 + 10); hit.setAttribute("height", s * 2 + 10);
                hit.setAttribute("fill", "transparent"); mainShape.appendChild(hit);
            } else {
                mainShape = document.createElementNS(svgNS, "rect");
                const displayW = Math.max(tW - 4, isM ? 20 : 2);
                mainShape.setAttribute("x", tX + 2); mainShape.setAttribute("y", tY);
                mainShape.setAttribute("width", displayW); mainShape.setAttribute("height", 40);
                mainShape.setAttribute("rx", "10"); mainShape.setAttribute("ry", "10");
                if (isP) {
                    mainShape.setAttribute("fill", "none"); mainShape.setAttribute("stroke", "#177196");
                    mainShape.setAttribute("stroke-width", "2"); mainShape.setAttribute("stroke-dasharray", "4,4");
                } else {
                    mainShape.setAttribute("fill", "#177196"); mainShape.setAttribute("opacity", "0.9");
                }
            }

            // Task/Milestone Group (Hit Area improvement)
            const tG = document.createElementNS(svgNS, "g");
            tG.style.cursor = "move";
            taskLayer.appendChild(tG);

            // Invisible hit box (covers shape and label)
            const hitBox = document.createElementNS(svgNS, "rect");
            hitBox.setAttribute("x", tX); hitBox.setAttribute("y", tY);
            hitBox.setAttribute("width", isM ? 200 : Math.max(tW, 200)); hitBox.setAttribute("height", 40);
            hitBox.setAttribute("fill", "white"); hitBox.setAttribute("fill-opacity", "0");
            hitBox.setAttribute("pointer-events", "all");
            tG.appendChild(hitBox);

            if (!isP && task._potentialDependencyTarget) {
                mainShape.setAttribute("stroke", "#edb268"); mainShape.setAttribute("stroke-width", "3");
            }
            if (!isP) mainShape.setAttribute("filter", "url(#drop-shadow)");
            tG.appendChild(mainShape);

            // Progress shade (6.10)
            if (!isM && !isP && task.progress > 0) {
                const progR = document.createElementNS(svgNS, "rect");
                const fullW = Math.max(tW - 4, 1);
                progR.setAttribute("x", tX + 2); progR.setAttribute("y", tY);
                progR.setAttribute("width", fullW * (task.progress / 100)); progR.setAttribute("height", 40);
                progR.setAttribute("rx", "10"); progR.setAttribute("ry", "10");
                progR.setAttribute("fill", "#094a63"); progR.setAttribute("pointer-events", "none");
                tG.appendChild(progR);
            }

            if (!isP) {
                const tT = document.createElementNS(svgNS, "text");
                const textX = tX + (isM ? 25 : 10); // Offset adjusted for diamond (8.5)
                tT.setAttribute("x", textX); tT.setAttribute("y", tY + 25);
                tT.setAttribute("fill", isM ? "#177196" : "white");
                tT.setAttribute("font-size", (11 * fontScale) + "px"); tT.setAttribute("pointer-events", "none");
                tT.textContent = task.name + (task.progress ? ` (${task.progress}%)` : "");
                tG.appendChild(tT);

                // Interactions on the Group container
                let moveTimeout = null;
                tG.addEventListener("mousedown", (e) => {
                    e.stopPropagation(); selectedTaskId = task.id; selectedDependencyId = null;
                    const rb = chartContainer.getBoundingClientRect();
                    moveStartMouseX = e.clientX - rb.left + chartContainer.scrollLeft;
                    moveStartMouseY = e.clientY - rb.top + chartContainer.scrollTop;
                    moveStartTaskDate = new Date(task.start); moveStartLaneId = task.laneId;
                    
                    moveTimeout = setTimeout(() => {
                        isMovingTask = true; movingTaskId = task.id;
                        drawChart();
                    }, 150); 
                });
                window.addEventListener("mouseup", () => { if(moveTimeout) { clearTimeout(moveTimeout); moveTimeout = null; } }, { once: true });
                
                tG.addEventListener("dblclick", (e) => {
                    if(moveTimeout) { clearTimeout(moveTimeout); moveTimeout = null; }
                    isMovingTask = false; movingTaskId = null; // Ensure no drag starts
                    e.stopPropagation();
                    const textX = tX + (isM ? 25 : 10);
                    const fO = document.createElementNS(svgNS, "foreignObject");
                    fO.setAttribute("x", textX); fO.setAttribute("y", tY + 10);
                    fO.setAttribute("width", isM ? 200 : Math.max(tW, 200)); fO.setAttribute("height", 30);
                    const div = document.createElement("div");
                    div.contentEditable = "true";
                    div.style.fontSize = (11 * fontScale) + "px";
                    div.style.color = isM ? "#177196" : "white";
                    div.style.background = "transparent";
                    div.style.border = "none";
                    div.style.outline = "none";
                    div.style.padding = "0";
                    div.style.whiteSpace = "nowrap";
                    div.textContent = task.name;
                    fO.appendChild(div); tG.appendChild(fO);
                    tT.style.display = "none";
                    div.focus();
                    
                    // Place cursor at the end
                    const range = document.createRange();
                    const sel = window.getSelection();
                    range.selectNodeContents(div);
                    range.collapse(false);
                    sel.removeAllRanges();
                    sel.addRange(range);

                    const save = () => {
                        const newN = div.textContent.trim();
                        if (newN) task.name = newN;
                        drawChart();
                    };
                    div.onblur = save;
                    div.onkeydown = (ev) => { 
                        if(ev.key === "Enter") { ev.preventDefault(); save(); } 
                        if(ev.key === "Escape") drawChart(); 
                    };
                });

                if (selectedTaskId === task.id) {
                    const hc = "#edb268", hs = 8, hm = hs/2;
                    const sx = (isM ? tX + 2 - 15 : tX + 2) - hm, sy = tY - hm;
                    const sw = (isM ? 30 : Math.max(tW - 4, 1)) + hm * 2, sh = 40 + hm * 2;
                    const mx = sx + sw/2, my = sy + sh/2;

                    const selR = document.createElementNS(svgNS, "rect");
                    selR.setAttribute("x", sx); selR.setAttribute("y", sy); selR.setAttribute("width", sw); selR.setAttribute("height", sh);
                    selR.setAttribute("rx", "12"); selR.setAttribute("ry", "12"); selR.setAttribute("fill", "none"); selR.setAttribute("stroke", hc); selR.setAttribute("stroke-width", "1.5");
                    svg.appendChild(selR);

                    const lH = document.createElementNS(svgNS, "rect");
                    lH.setAttribute("x", sx - 2); lH.setAttribute("y", my - hs/2); lH.setAttribute("width", hs); lH.setAttribute("height", hs);
                    lH.setAttribute("fill", hc); lH.style.cursor = "ew-resize";
                    lH.addEventListener("mousedown", (e) => { e.stopPropagation(); isResizingTask = true; resizeType = 'start'; resizingTaskId = task.id; });
                    svg.appendChild(lH);

                    const rH = document.createElementNS(svgNS, "rect");
                    rH.setAttribute("x", sx + sw - hs + 2); rH.setAttribute("y", my - hs/2); rH.setAttribute("width", hs); rH.setAttribute("height", hs);
                    rH.setAttribute("fill", "white"); rH.setAttribute("stroke", hc); rH.setAttribute("stroke-width", "2"); rH.style.cursor = "ew-resize";
                    rH.addEventListener("mousedown", (e) => { e.stopPropagation(); isResizingTask = true; resizeType = 'end'; resizingTaskId = task.id; });
                    svg.appendChild(rH);

                    const infoB = document.createElementNS(svgNS, "g"); infoB.style.cursor = "pointer";
                    const ir = document.createElementNS(svgNS, "rect");
                    ir.setAttribute("x", sx + sw - 12); ir.setAttribute("y", sy - 15); ir.setAttribute("width", "14"); ir.setAttribute("height", "14"); ir.setAttribute("rx", "4"); ir.setAttribute("fill", hc);
                    infoB.appendChild(ir);
                    const it = document.createElementNS(svgNS, "text");
                    it.setAttribute("x", sx + sw - 5); it.setAttribute("y", sy - 5); it.setAttribute("text-anchor", "middle"); it.setAttribute("fill", "white"); it.setAttribute("font-size", "10px"); it.textContent = "i";
                    infoB.appendChild(it); infoB.addEventListener("mousedown", (e) => { e.stopPropagation(); openDetailPane(task); });
                    taskLayer.appendChild(infoB);
                }
            }
        });

        // Domain Pane (Labels) - DRAW LAST TO BE ON TOP
        lanes.forEach((lane, idx) => {
            const lY = lane.y, lH = lane.height;
            const dG = document.createElementNS(svgNS, "g"); dG.classList.add("sticky-pane");
            const dR = document.createElementNS(svgNS, "rect");
            dR.setAttribute("x", "0"); dR.setAttribute("y", lY); dR.setAttribute("width", domainWidth); dR.setAttribute("height", lH);
            dR.setAttribute("fill", idx % 2 === 0 ? "white" : "#f8fafc"); dG.appendChild(dR);
            const lT = document.createElementNS(svgNS, "text");
            lT.setAttribute("x", 40); lT.setAttribute("y", lY + lH / 2 + 5);
            lT.setAttribute("fill", "#475569"); lT.setAttribute("font-size", (11 * fontScale) + "px");
            lT.setAttribute("font-weight", "600"); lT.textContent = lane.name;
            lT.setAttribute("pointer-events", "all"); lT.style.cursor = "pointer";
            lT.addEventListener("dblclick", (e) => {
                e.stopPropagation();
                const fO = document.createElementNS(svgNS, "foreignObject");
                fO.setAttribute("x", 40); fO.setAttribute("y", lY + lH/2 - 10);
                fO.setAttribute("width", domainWidth - 50); fO.setAttribute("height", 30);
                const div = document.createElement("div");
                div.contentEditable = "true";
                div.style.fontSize = (11 * fontScale) + "px";
                div.style.fontWeight = "600";
                div.style.color = "#475569";
                div.style.background = "transparent";
                div.style.border = "none";
                div.style.outline = "none";
                div.style.padding = "0";
                div.textContent = lane.name;
                fO.appendChild(div); dG.appendChild(fO);
                lT.style.display = "none";
                div.focus();
                const save = () => {
                    const newN = div.textContent.trim();
                    if (newN) lane.name = newN;
                    drawChart();
                };
                div.onblur = save;
                div.onkeydown = (ev) => { if(ev.key === "Enter") { ev.preventDefault(); save(); } if(ev.key === "Escape") drawChart(); };
            });
            dG.appendChild(lT);
            
            const hG = document.createElementNS(svgNS, "g"); hG.style.cursor = "grab";
            hG.addEventListener("mousedown", (e) => {
                e.stopPropagation(); e.preventDefault();
                isDraggingLane = true; dragStartLaneIdx = idx;
                const r = chartContainer.getBoundingClientRect();
                dragLaneMouseY = e.clientY - r.top; drawChart();
            });
            for(let i=0; i<3; i++) {
                const ln = document.createElementNS(svgNS, "line");
                ln.setAttribute("x1", "10"); ln.setAttribute("y1", lY + (lH / 2) - 4 + (i * 4));
                ln.setAttribute("x2", "25"); ln.setAttribute("y2", lY + (lH / 2) - 4 + (i * 4));
                ln.setAttribute("stroke", "#177196"); ln.setAttribute("stroke-width", "2"); hG.appendChild(ln);
            }
            dG.appendChild(hG); overlayLayer.appendChild(dG);
        });

        // Lane '+' buttons
        lanes.forEach((lane, idx) => {
            const lY = lane.y, lH = lane.height;
            const aG = document.createElementNS(svgNS, "g"); aG.classList.add("sticky-pane"); aG.style.cursor = "pointer";
            aG.addEventListener("mousedown", (e) => {
                e.preventDefault(); e.stopPropagation();
                lanes.splice(idx + 1, 0, { id: Date.now(), name: `ドメイン ${lanes.length+1}` }); drawChart();
            });
            const c = document.createElementNS(svgNS, "circle");
            c.setAttribute("cx", domainWidth - 15); c.setAttribute("cy", lY + lH); c.setAttribute("r", "8"); c.setAttribute("fill", "#177196"); aG.appendChild(c);
            const t = document.createElementNS(svgNS, "text");
            t.setAttribute("x", domainWidth - 15); t.setAttribute("y", lY + lH + 4); t.setAttribute("text-anchor", "middle"); t.setAttribute("fill", "white"); t.setAttribute("font-size", "12px"); t.textContent = "+";
            aG.appendChild(t); overlayLayer.appendChild(aG);
        });

        // Floating Lane
        if (isDraggingLane && dragStartLaneIdx >= 0) {
            const lane = lanes[dragStartLaneIdx];
            const fG = document.createElementNS(svgNS, "g"); fG.classList.add("sticky-pane");
            const fR = document.createElementNS(svgNS, "rect");
            fR.setAttribute("x", 0); fR.setAttribute("y", dragLaneMouseY - 30); fR.setAttribute("width", domainWidth); fR.setAttribute("height", lane.height || 60);
            fR.setAttribute("fill", "white"); fR.setAttribute("stroke", "#177196"); fR.setAttribute("stroke-width", "2"); fR.setAttribute("opacity", "0.8");
            fG.appendChild(fR); overlayLayer.appendChild(fG);
        }

        // Today Line (4.7)
        if (showTodayLine) {
            const now = new Date(); const bMD = getBaseDate();
            const diffD = (now.getTime() - bMD.getTime()) / 86400000;
            if (diffD >= 0 && diffD <= daysToDisplay) {
                const geom = getTaskGeometry(now, now);
                const l = document.createElementNS(svgNS, "line");
                l.setAttribute("x1", geom.x); l.setAttribute("y1", totalHeaderHeight); l.setAttribute("x2", geom.x); l.setAttribute("y2", height);
                l.setAttribute("stroke", "#ef4444"); l.setAttribute("stroke-width", "2"); taskLayer.appendChild(l);
            }
        }

        // Domain Divider
        const dDivG = document.createElementNS(svgNS, "g"); dDivG.classList.add("sticky-pane");
        const divider = document.createElementNS(svgNS, "line");
        divider.setAttribute("x1", domainWidth); divider.setAttribute("y1", 0); divider.setAttribute("x2", domainWidth); divider.setAttribute("y2", height);
        divider.setAttribute("stroke", "#177196"); divider.setAttribute("stroke-width", "2"); dDivG.appendChild(divider);
        const handle = document.createElementNS(svgNS, "rect");
        handle.setAttribute("x", domainWidth - 4); handle.setAttribute("y", 0); handle.setAttribute("width", "8"); handle.setAttribute("height", height);
        handle.setAttribute("fill", "transparent"); handle.style.cursor = "col-resize";
        handle.addEventListener("mousedown", (e) => { e.stopPropagation(); isResizingDomain = true; domainResizeStartX = e.clientX; originalDomainWidth = domainWidth; });
        dDivG.appendChild(handle); svg.appendChild(dDivG);

        // Initial sticky sync
        syncStickyPanes(scrollLeft, svg);
        return svg;
    }

    function syncStickyPanes(sLeft, parent) {
        const panes = (parent || chartContainer).querySelectorAll('.sticky-pane');
        panes.forEach(p => p.setAttribute("transform", `translate(${sLeft}, 0)`));
    }
    chartContainer.addEventListener('scroll', () => syncStickyPanes(chartContainer.scrollLeft));

    function drawChart() {
        if (!chartContainer) return;
        try {
            const minW = calculateMinDomainWidth();
            if (domainWidth < minW) domainWidth = minW;
            chartContainer.innerHTML = '';
            const totalH = updateLanePositions();
        const svg = createChartSVG(totalH + 100);
            chartContainer.appendChild(svg);
        } catch (e) {
            chartContainer.innerHTML = `<div style="padding:20px; color:red;">Error: ${e.message}</div>`;
        }
    }

    function getWeekNumber(d) {
        let t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
        t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay()||7));
        var ys = new Date(Date.UTC(t.getUTCFullYear(),0,1));
        return Math.ceil((((t - ys) / 86400000) + 1)/7);
    }

    function updateUnitActive() {
        [btnDay, btnWeek, btnProject].forEach(btn => btn?.classList.remove('active'));
        if (currentUnit === 'day' && btnDay) btnDay.classList.add('active');
        if (currentUnit === 'week' && btnWeek) btnWeek.classList.add('active');
        if (currentUnit === 'project' && btnProject) btnProject.classList.add('active');
    }

    function centerOnToday() {
        if (currentUnit === 'project') return;
        setTimeout(() => {
            const now = new Date();
            const cW = chartContainer.clientWidth;
            const chartAreaWidth = cW - domainWidth;
            
            // Check if any task is visible if we center on today
            const geomToday = getTaskGeometry(now, now);
            const viewStart = now.getTime() - (chartAreaWidth / 2) * (86400000 / (geomToday.cWidth * geomToday.scale));
            const viewEnd = now.getTime() + (chartAreaWidth / 2) * (86400000 / (geomToday.cWidth * geomToday.scale));
            
            const isAnyVisible = tasks.some(t => t.start.getTime() <= viewEnd && t.end.getTime() >= viewStart);
            
            let focusDate = now;
            if (!isAnyVisible && tasks.length > 0) {
                // Find closest task to center on (10.1)
                let closest = tasks[0];
                let minD = Math.min(Math.abs(tasks[0].start - now), Math.abs(tasks[0].end - now));
                tasks.forEach(t => {
                    const d = Math.min(Math.abs(t.start - now), Math.abs(t.end - now));
                    if (d < minD) { minD = d; closest = t; }
                });
                focusDate = new Date((closest.start.getTime() + closest.end.getTime()) / 2);
            }

            const geom = getTaskGeometry(focusDate, focusDate);
            const targetX = geom.x - domainWidth - chartAreaWidth / 2;
            chartContainer.scrollLeft = targetX;
        }, 50);
    }

    if (btnDay) btnDay.onclick = () => { currentUnit = 'day'; updateUnitActive(); drawChart(); centerOnToday(); };
    if (btnWeek) btnWeek.onclick = () => { currentUnit = 'week'; updateUnitActive(); drawChart(); centerOnToday(); };
    if (btnProject) btnProject.onclick = () => { currentUnit = 'project'; updateUnitActive(); chartContainer.scrollLeft = 0; drawChart(); };

    if (btnIncrease) btnIncrease.onclick = () => { fontScale += 0.1; drawChart(); };
    if (btnDecrease) btnDecrease.onclick = () => { if (fontScale > 0.5) { fontScale -= 0.1; drawChart(); } };

    if (btnNew) btnNew.onclick = () => {
        if (confirm('プロジェクトを新規作成しますか？')) {
            tasks = []; dependencies = []; lanes.length = 0;
            lanes.push({id:1, name:'ドメイン A'}, {id:2, name:'ドメイン B'}, {id:3, name:'ドメイン C'}, {id:4, name:'ドメイン D'});
            projectName.textContent = '新規プロジェクト';
            startDate = new Date(); startDate.setHours(0, 0, 0, 0); startDate.setDate(startDate.getDate() - 180);
            drawChart();
        }
    };
    if (btnSave) btnSave.onclick = () => {
        const data = { projectName: projectName.textContent, tasks, dependencies, lanes };
        const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
        const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url;
        const now = new Date(); const dateStr = now.getFullYear() + String(now.getMonth()+1).padStart(2,'0') + String(now.getDate()).padStart(2,'0');
        a.download = `${projectName.textContent}_${dateStr}.json`; a.click();
    };
    if (btnCsv) btnCsv.onclick = () => {
        let csv = "ID,Name,Start,End,Lane,Progress,Tags,Memo\n";
        tasks.forEach(t => {
            const l = lanes.find(ln => ln.id == t.laneId);
            const row = [t.id, t.name, formatDate(t.start), formatDate(t.end), l?l.name:'', t.progress, (t.tags||[]).join(';'), (t.memo||'').replace(/\n/g,' ')];
            csv += row.map(v => `"${v}"`).join(',') + "\n";
        });
        const blob = new Blob(["\uFEFF" + csv], {type: 'text/csv;charset=utf-8;'});
        const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url;
        const now = new Date(); const dateStr = now.getFullYear() + String(now.getMonth()+1).padStart(2,'0') + String(now.getDate()).padStart(2,'0');
        a.download = `${projectName.textContent}_${dateStr}.csv`; a.click();
    };
    if (btnSvg) btnSvg.onclick = () => {
        const originalSvg = chartContainer.querySelector('svg');
        if (!originalSvg) return;
        const svgClone = originalSvg.cloneNode(true);
        // Reset sticky transformation for export (fix offset)
        const panes = svgClone.querySelectorAll('.sticky-pane');
        panes.forEach(p => p.setAttribute("transform", "translate(0,0)"));
        const svgData = new XMLSerializer().serializeToString(svgClone);
        const preface = '<?xml version="1.0" standalone="no"?>\r\n';
        const svgBlob = new Blob([preface + svgData], {type: "image/svg+xml;charset=utf-8"});
        const url = URL.createObjectURL(svgBlob); const a = document.createElement('a'); a.href = url;
        const now = new Date(); const dateStr = now.getFullYear() + String(now.getMonth()+1).padStart(2,'0') + String(now.getDate()).padStart(2,'0');
        a.download = `${projectName.textContent}_${dateStr}.svg`; a.click();
    };
    if (btnPng) btnPng.onclick = () => {
        const originalSvg = chartContainer.querySelector('svg');
        if (!originalSvg) return;
        const width = originalSvg.getAttribute('width');
        const height = originalSvg.getAttribute('height');
        const svgClone = originalSvg.cloneNode(true);
        const panes = svgClone.querySelectorAll('.sticky-pane');
        panes.forEach(p => p.setAttribute("transform", "translate(0,0)"));
        const svgData = new XMLSerializer().serializeToString(svgClone);
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        const img = new Image();
        const svgBlob = new Blob([svgData], {type: 'image/svg+xml;charset=utf-8'});
        const url = URL.createObjectURL(svgBlob);
        img.onload = () => {
            ctx.fillStyle = "white"; ctx.fillRect(0, 0, width, height); // Background
            ctx.drawImage(img, 0, 0);
            const pngUrl = canvas.toDataURL("image/png");
            const a = document.createElement('a'); a.href = pngUrl;
            const now = new Date(); const dateStr = now.getFullYear() + String(now.getMonth()+1).padStart(2,'0') + String(now.getDate()).padStart(2,'0');
            a.download = `${projectName.textContent}_${dateStr}.png`; a.click();
            URL.revokeObjectURL(url);
        };
        img.src = url;
    };
    if (btnLoad) btnLoad.onclick = () => inputLoad.click();
    if (inputLoad) inputLoad.onchange = (e) => {
        const file = e.target.files[0]; if (!file) return;
        const reader = new FileReader(); reader.onload = (ev) => {
            const data = JSON.parse(ev.target.result); projectName.textContent = data.projectName || '読み込みプロジェクト';
            tasks = data.tasks.map(t => ({...t, start: new Date(t.start), end: new Date(t.end), actualStart: t.actualStart?new Date(t.actualStart):null, actualEnd:t.actualEnd?new Date(t.actualEnd):null}));
            dependencies = data.dependencies || []; lanes.length = 0; (data.lanes || []).forEach(l => lanes.push(l));
            if (tasks.length > 0) {
                let minDate = new Date(tasks[0].start);
                tasks.forEach(t => { if (t.start < minDate) minDate = new Date(t.start); });
                minDate.setDate(minDate.getDate() - 7); startDate = minDate;
            }
            drawChart();
        };
        reader.readAsText(file);
    };

    window.onmousemove = (e) => {
        const r = chartContainer.getBoundingClientRect();
        const mX = e.clientX - r.left + chartContainer.scrollLeft;
        const mY = e.clientY - r.top + chartContainer.scrollTop;

        if (isCreatingTask) {
            const bMD = getBaseDate(); const geom = getTaskGeometry(bMD, bMD);
            const dOff = Math.floor((mX - domainWidth) / (geom.cWidth * geom.scale));
            const d = new Date(bMD); d.setDate(bMD.getDate() + dOff);
            previewTask = { laneId: dragLaneIdx, start: new Date(Math.min(dragStartPos.date, d)), end: new Date(Math.max(dragStartPos.date, d)), name: '新規タスク' };
            drawChart();
        }
        if (isMovingTask && movingTaskId) {
            const t = tasks.find(o => o.id === movingTaskId);
            if (t) {
                const bMD = getBaseDate(); const geom = getTaskGeometry(bMD, bMD);
                const dDiff = Math.round((mX - moveStartMouseX) / (geom.cWidth * geom.scale));
                const dur = t.end - t.start; t.start = new Date(moveStartTaskDate); t.start.setDate(t.start.getDate() + dDiff);
                t.end = new Date(t.start.getTime() + dur);
                let targetL = lanes.find(l => mY >= l.y && mY < l.y + l.height);
                if (!targetL) {
                    if (mY < lanes[0].y) targetL = lanes[0];
                    if (mY >= lanes[lanes.length-1].y + lanes[lanes.length-1].height) targetL = lanes[lanes.length-1];
                }
                if (targetL) t.laneId = targetL.id;
                let foundT = null;
                const tg = getTaskGeometry(t.start, t.end); const ty = getTaskY(t);
                tasks.forEach(o => {
                    if (o.id !== t.id) {
                        const og = getTaskGeometry(o.start, o.end); const oy = getTaskY(o);
                        const intersect = !(tg.x + tg.w < og.x || og.x + og.w < tg.x || ty + 40 < oy || oy + 40 < ty);
                        if (intersect) foundT = o.id;
                    }
                });
                t._potentialDependencyTarget = foundT; drawChart();
            }
        }
        if (isResizingTask && resizingTaskId) {
            const t = tasks.find(o => o.id === resizingTaskId);
            const bMD = getBaseDate(); const geom = getTaskGeometry(bMD, bMD);
            const dOff = Math.floor((mX - domainWidth) / (geom.cWidth * geom.scale));
            const d = new Date(bMD); d.setDate(bMD.getDate() + dOff);
            if (resizeType === 'start') { if (d <= t.end) t.start = d; } else { if (d >= t.start) t.end = d; }
            drawChart();
        }
        if (isDraggingLane) { dragLaneMouseY = mY; drawChart(); }
        if (isResizingDomain) { const dx = e.clientX - domainResizeStartX; domainWidth = Math.max(80, originalDomainWidth + dx); drawChart(); }
    };

    window.onmouseup = (e) => {
        if (isCreatingTask) { isCreatingTask = false; if (previewTask) tasks.push({...previewTask, id: Date.now()}); previewTask = null; drawChart(); }
        if (isMovingTask) {
            const t = tasks.find(o => o.id === movingTaskId);
            if (t) {
                const r = chartContainer.getBoundingClientRect();
                const mY = e.clientY - r.top + chartContainer.scrollTop;
                let targetL = lanes.find(l => mY >= l.y && mY < l.y + l.height);
                if (!targetL) {
                    if (mY < lanes[0].y) targetL = lanes[0];
                    if (mY >= lanes[lanes.length-1].y + lanes[lanes.length-1].height) targetL = lanes[lanes.length-1];
                }
                if (targetL) t.laneId = targetL.id;

                if (t._potentialDependencyTarget) {
                    dependencies.push({ from: t.id, to: t._potentialDependencyTarget });
                    t.start = new Date(moveStartTaskDate); t.end = new Date(t.start.getTime() + (t.end - t.start));
                    t.laneId = moveStartLaneId; delete t._potentialDependencyTarget;
                }
            }
            isMovingTask = false; movingTaskId = null; drawChart();
        }
        if (isResizingTask) { isResizingTask = false; resizingTaskId = null; drawChart(); }
        if (isDraggingLane) {
            const r = chartContainer.getBoundingClientRect(); const mY = e.clientY - r.top + chartContainer.scrollTop;
            const targetL = lanes.find(l => mY >= l.y && mY < l.y + l.height);
            if (targetL) { const tidx = lanes.indexOf(targetL); const l = lanes.splice(dragStartLaneIdx, 1)[0]; lanes.splice(tidx, 0, l); }
            isDraggingLane = false; drawChart();
        }
        if (isResizingDomain) { isResizingDomain = false; drawChart(); }
    };

    chartContainer.onmousedown = (e) => {
        const r = chartContainer.getBoundingClientRect(); const mX = e.clientX - r.left + chartContainer.scrollLeft; const mY = e.clientY - r.top + chartContainer.scrollTop;
        if (mX > domainWidth) {
            const targetL = lanes.find(l => mY >= l.y && mY < l.y + l.height);
            if (!isMovingTask && !isResizingTask) {
                isCreatingTask = true; 
                dragLaneIdx = targetL ? targetL.id : (lanes[0]?.id || 1); 
                const bMD = getBaseDate(); const geom = getTaskGeometry(bMD, bMD);
                const dOff = Math.floor((mX - domainWidth) / (geom.cWidth * geom.scale));
                const d = new Date(bMD); d.setDate(bMD.getDate() + dOff); dragStartPos = { x: mX, y: mY, date: d };
            }
            selectedTaskId = null; selectedDependencyId = null;
            drawChart(); 
        }
    };

    chartContainer.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const r = chartContainer.getBoundingClientRect();
        const mX = e.clientX - r.left + chartContainer.scrollLeft;
        const mY = e.clientY - r.top + chartContainer.scrollTop;
        if (mX > domainWidth) {
            const targetL = lanes.find(l => mY >= l.y && mY < l.y + l.height);
            if (targetL) {
                const bMD = getBaseDate(); const geom = getTaskGeometry(bMD, bMD);
                const dOff = Math.floor((mX - domainWidth) / (geom.cWidth * geom.scale));
                const d = new Date(bMD); d.setDate(bMD.getDate() + dOff);
                const newM = { id: Date.now(), name: '新規マイルストン', start: d, end: d, laneId: targetL.id, checklist: [], tags: [], memo: '', progress: 0 };
                tasks.push(newM); drawChart();
            }
        }
    });

    // Deletion
    const deleteModal = document.getElementById('delete-modal');
    document.getElementById('modal-btn-yes').onclick = () => {
        if (selectedTaskId) { tasks = tasks.filter(t => t.id !== selectedTaskId); dependencies = dependencies.filter(d => d.from !== selectedTaskId && d.to !== selectedTaskId); selectedTaskId = null; drawChart(); }
        deleteModal.style.display = 'none';
    };
    document.getElementById('modal-btn-no').onclick = () => { deleteModal.style.display = 'none'; };
    window.onkeydown = (e) => {
        if (e.key === 'Delete') {
            if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
            if (selectedTaskId) deleteModal.style.display = 'flex';
            if (selectedDependencyId !== null) { dependencies.splice(selectedDependencyId, 1); selectedDependencyId = null; drawChart(); }
        }
        if (e.key === 'Escape' && deleteModal.style.display === 'flex') deleteModal.style.display = 'none';
        if (e.key === 'Enter' && deleteModal.style.display === 'flex') document.getElementById('modal-btn-yes').click();
    };

    // Detail Pane
    const detailPane = document.getElementById('task-detail-pane');
    const detailName = document.getElementById('detail-name'), detailStart = document.getElementById('detail-start'), detailEnd = document.getElementById('detail-end'), detailActualStart = document.getElementById('detail-actual-start'), detailActualEnd = document.getElementById('detail-actual-end'), detailLane = document.getElementById('detail-lane'), detailTags = document.getElementById('detail-tags'), detailMemo = document.getElementById('detail-memo'), detailProgress = document.getElementById('detail-progress'), detailDuration = document.getElementById('detail-duration');

    function syncTaskFromUI() {
        const t = tasks.find(o => o.id === selectedTaskId); if (!t) return;
        t.name = detailName.value; 
        const sVal = detailStart.value.split('-'); if (sVal.length === 3) t.start = new Date(sVal[0], sVal[1]-1, sVal[2]);
        const eVal = detailEnd.value.split('-'); if (eVal.length === 3) t.end = new Date(eVal[0], eVal[1]-1, eVal[2]);
        const asVal = detailActualStart.value.split('-'); t.actualStart = asVal.length === 3 ? new Date(asVal[0], asVal[1]-1, asVal[2]) : null;
        const aeVal = detailActualEnd.value.split('-'); t.actualEnd = aeVal.length === 3 ? new Date(aeVal[0], aeVal[1]-1, aeVal[2]) : null;
        t.laneId = parseInt(detailLane.value); t.memo = detailMemo.value; t.tags = detailTags.value.split(',').map(s => s.trim()).filter(s => s); t.progress = parseInt(detailProgress.value) || 0;
        detailDuration.value = Math.max(0, Math.round((t.end - t.start) / 86400000) + 1);
        drawChart();
    }
    [detailName, detailStart, detailEnd, detailActualStart, detailActualEnd, detailLane, detailTags, detailMemo, detailProgress].forEach(el => { if (el) el.addEventListener(el.tagName === 'SELECT' || el.type === 'date' || el.type === 'number' ? 'change' : 'input', syncTaskFromUI); });

    function openDetailPane(task) {
        selectedTaskId = task.id; detailName.value = task.name; detailStart.value = formatDate(task.start); detailEnd.value = formatDate(task.end); detailActualStart.value = formatDate(task.actualStart); detailActualEnd.value = formatDate(task.actualEnd); detailProgress.value = task.progress || 0; detailTags.value = (task.tags || []).join(', ');
        detailLane.innerHTML = ''; lanes.forEach(l => { const opt = document.createElement('option'); opt.value = l.id; opt.textContent = l.name; if (l.id === task.laneId) opt.selected = true; detailLane.appendChild(opt); });
        detailDuration.value = Math.max(0, Math.round((task.end - task.start) / 86400000) + 1);
        renderChecklist(task); detailMemo.value = task.memo || ''; detailPane.classList.add('open');
    }
    function formatDate(d) { if (!d) return ''; const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), r = String(d.getDate()).padStart(2,'0'); return `${y}-${m}-${r}`; }
    function renderChecklist(task) {
        const cContainer = document.getElementById('checklist-container'); cContainer.innerHTML = '';
        (task.checklist || []).forEach((item, idx) => {
            const div = document.createElement('div'); div.className = 'checklist-item'; div.innerHTML = `<input type="checkbox" ${item.done ? 'checked' : ''}><span>${item.text}</span><button class="btn-remove">×</button>`;
            div.querySelector('input').onclick = () => { item.done = !item.done; updateProgressFromChecklist(task); };
            div.querySelector('.btn-remove').onclick = () => { task.checklist.splice(idx, 1); updateProgressFromChecklist(task); renderChecklist(task); };
            cContainer.appendChild(div);
        });
    }
    function updateProgressFromChecklist(task) { if (!task.checklist || task.checklist.length === 0) return; task.progress = Math.round((task.checklist.filter(i => i.done).length / task.checklist.length) * 100); detailProgress.value = task.progress; drawChart(); }
    document.getElementById('btn-add-checklist').onclick = () => { const input = document.getElementById('checklist-input'), text = input.value.trim(); if (!text) return; const t = tasks.find(o => o.id === selectedTaskId); if (t) { if (!t.checklist) t.checklist = []; t.checklist.push({ text, done: false }); input.value = ''; updateProgressFromChecklist(t); renderChecklist(t); } };
    document.getElementById('close-detail').onclick = () => detailPane.classList.remove('open');
    document.getElementById('save-detail').onclick = () => detailPane.classList.remove('open');

    function saveToLocalStorage() {
        const data = { projectName: projectName.textContent, tasks, dependencies, lanes, currentUnit, fontScale };
        localStorage.setItem('gantt_project', JSON.stringify(data));
    }

    function loadFromLocalStorage() {
        const saved = localStorage.getItem('gantt_project');
        if (!saved) return false;
        try {
            const data = JSON.parse(saved);
            projectName.textContent = data.projectName || '新規プロジェクト';
            currentUnit = data.currentUnit || 'week';
            fontScale = data.fontScale || 1.0;
            tasks = (data.tasks || []).map(t => ({
                ...t, 
                start: new Date(t.start), 
                end: new Date(t.end),
                actualStart: t.actualStart ? new Date(t.actualStart) : null,
                actualEnd: t.actualEnd ? new Date(t.actualEnd) : null,
                checklist: t.checklist || []
            }));
            dependencies = data.dependencies || [];
            lanes.length = 0;
            (data.lanes || []).forEach(l => lanes.push(l));
            
            if (tasks.length > 0) {
                let minDate = new Date(tasks[0].start);
                tasks.forEach(t => { if (t.start < minDate) minDate = new Date(t.start); });
                minDate.setDate(minDate.getDate() - 7);
                startDate = minDate;
            }
            updateUnitActive();
            return true;
        } catch (e) { console.error("Load error", e); return false; }
    }

    // Initial Load
    const hasData = loadFromLocalStorage();
    drawChart();
    centerOnToday();

    // Redefine drawChart to include auto-save
    const originalDrawChart = drawChart;
    drawChart = () => { originalDrawChart(); saveToLocalStorage(); };
});
