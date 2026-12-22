<?php
// Shared HTML is generated from the same club-email.mjs used by both Supabase projects.
function bsvClubEmailPartners($records) {
    $result = array();
    foreach (is_array($records) ? $records : array() as $s) {
        if (!is_array($s) || empty($s['id']) || empty($s['name']) || empty($s['logo']) || empty($s['website'])) continue;
        $logo = parse_url($s['logo']); $url = parse_url($s['website']);
        if (!$logo || ($logo['scheme'] ?? '') !== 'https' || ($logo['host'] ?? '') !== 'bsvnordstern.de' || isset($logo['user']) || isset($logo['pass']) || strpos($logo['path'] ?? '', '/images/sponsors/') !== 0 || !$url || !in_array($url['scheme'] ?? '', array('https','http'), true) || isset($url['user']) || isset($url['pass'])) continue;
        if (!isset($s['width'],$s['height']) || !is_int($s['width']) || !is_int($s['height']) || $s['width']<1 || $s['width']>112 || $s['height']<1 || $s['height']>64) continue;
        $result[$s['id']] = array_intersect_key($s,array_flip(array('id','name','website','logo','width','height')));
    }
    return array_values($result);
}
function bsvClubEmailSponsorSnapshot($key) {
    $directory = __DIR__ . '/.club-email-public-cache';
    if (!is_dir($directory)) @mkdir($directory,0700,true);
    $path = $directory . '/' . hash('sha256',$key) . '.json';
    if (is_link($path)) return array();
    $file = @fopen($path,'c+');
    if (!$file || !flock($file,LOCK_EX)) { if ($file) fclose($file); return array(); }
    @chmod($path,0600);
    try {
        $cached = json_decode(stream_get_contents($file),true);
        if (is_array($cached) && ($cached['created'] ?? 0)>time()-172800 && isset($cached['sponsors']) && is_array($cached['sponsors'])) return array_slice(bsvClubEmailPartners($cached['sponsors']),0,4);
        $context=stream_context_create(array('http'=>array('timeout'=>4,'header'=>"Accept: application/json\r\n")));
        $raw=@file_get_contents('https://bsvnordstern.de/mitgliedschaft-sponsoren.json',false,$context,0,131072);
        $feed=is_string($raw)?json_decode($raw,true):null;
        $pool=bsvClubEmailPartners(is_array($feed)?($feed['sponsors']??array()):array());shuffle($pool);$selected=array_slice($pool,0,4);
        ftruncate($file,0);rewind($file);fwrite($file,json_encode(array('created'=>time(),'sponsors'=>$selected),JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES));fflush($file);
        // Only public selections are retained. Bound the cache without touching other files.
        foreach (glob($directory.'/*.json')?:array() as $old) if ($old!==$path && !is_link($old) && filemtime($old)<time()-172800) @unlink($old);
        return $selected;
    } finally { flock($file,LOCK_UN);fclose($file); }
}
// Same public design feed as club-email-brand.mjs. No application or
// contact data is sent. Limit an unavailable Suite to one short wait per request.
function bsvClubEmailBrand() {
    static $loaded = false, $settings = null;
    if ($loaded || !function_exists('curl_init')) return $settings;
    $loaded = true;
    try {
        $request = curl_init('https://suite.bsvnordstern.de/suite-brand.json');
        curl_setopt_array($request, array(
            CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT_MS => 650, CURLOPT_TIMEOUT_MS => 1200,
            CURLOPT_MAXFILESIZE => 8192, CURLOPT_HTTPHEADER => array('Accept: application/json'),
        ));
        $raw = @curl_exec($request);
        if (is_string($raw) && curl_getinfo($request, CURLINFO_HTTP_CODE) === 200) {
            $brand = json_decode($raw, true, 6);
            if (is_array($brand)) $settings = $brand;
        }
    } catch (Throwable $ignored) { /* The design feed must never prevent an alert. */ }
    return $settings;
}

function bsvClubEmailColors($brand) {
    $default = array('background'=>'#071f16', 'panel'=>'#164f32', 'primary'=>'#91c82f', 'accent'=>'#f4d638',
        'muted'=>'#a8cbb4', 'surface'=>'#f4f1e8', 'ink'=>'#10251a');
    $colors = array();
    foreach ($default as $key => $_) {
        $value = $brand['color_scheme'][$key] ?? null;
        if (!is_string($value) || !preg_match('/^#[a-f0-9]{6}$/iD', $value)) return $default;
        $colors[$key] = strtolower($value);
    }
    return $colors;
}

// Honor preferred text colors where legible, including on custom light palettes.
function bsvClubEmailTextOn($background, $preferred) {
    $luminance = function ($hex) {
        $result = 0;
        foreach (array(1=>0.2126, 3=>0.7152, 5=>0.0722) as $i => $weight) {
            $v = hexdec(substr($hex, $i, 2)) / 255;
            $result += $weight * ($v <= 0.04045 ? $v / 12.92 : pow(($v + 0.055) / 1.055, 2.4));
        }
        return $result;
    };
    $bg = $luminance($background);
    foreach (array($preferred, '#ffffff', '#10251a') as $color) {
        $fg = $luminance($color);
        if ((max($bg, $fg) + 0.05) / (min($bg, $fg) + 0.05) >= 4.5) return $color;
    }
    return '#000000';
}

// Theme the generated shell before inserting any subject, message or partner text.
function bsvClubEmailTheme($template, $colors, $theme) {
    $versions = array('winter'=>1, 'christmas'=>3, 'easter'=>3, 'summer'=>2, 'girls_day'=>2);
    if (!is_string($theme) || !isset($versions[$theme])) $theme = 'football';
    $palette = implode(',', $colors);
    $light = $palette === '#ffffff,#164f32,#e4e7e5,#164f32,#d2d8d4,#f5f6f5,#26332c';
    $pride = $palette === '#171a36,#293777,#28b678,#ffd447,#c6d5ff,#fff8f1,#17213a';
    $start = strpos($template, '<tr data-bsv-email-header>');
    $body = strpos($template, '<tr><td class="bsv-email-content"');
    $footer = strpos($template, '<tr data-bsv-email-footer>');
    if ($start === false || $body === false || $footer === false || $start >= $body || $body >= $footer) return $template;

    $shell = strtr(substr($template, 0, $start), array(
        'data-bsv-email-standard="1"' => 'data-bsv-email-standard="1" data-bsv-email-theme="'.$theme.'"',
        '#eef2ee' => $colors['surface'], '#17251b' => bsvClubEmailTextOn('#ffffff', $colors['ink']),
    ));
    $header = substr($template, $start, $body - $start);
    $organic = 'https://bsvnordstern.de/images/onboarding/email-header-organic.png';
    if ($light) {
        // Match the newsletter: transparent artwork inside the solid cell allows
        // text and background to adapt together in Apple Mail and Outlook.
        $image = 'https://suite.bsvnordstern.de/brand/headers/light-v2.png';
        $table = '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">';
        $art = "background-image:url('".$organic."');background-size:cover;background-position:center;background-repeat:no-repeat;";
        $header = strtr($header, array(
            ' background="'.$organic.'"' => ' class="newsletter-light-header"',
            $art => '', $organic => $image,
            $table => substr($table, 0, -1).' background="'.$image.'" style="'.strtr($art, array($organic=>$image, 'position:center'=>'position:right center')).'">',
            '#092f20'=>'#ffffff', '#ffffff'=>'#26332c', '#f4d638'=>'#164f32',
        ));
        $darkStyles = function ($prefix) {
            $cell = $prefix.'.newsletter-light-header';
            return $cell.'{background-color:#102e22!important;color:#f6faf7!important;border-bottom-color:#94cda8!important}'.
                $cell.' p,'.$cell.' h1{color:#f6faf7!important}';
        };
        $shell = str_replace('</style>', '@media (prefers-color-scheme: dark){'.$darkStyles('').'}'.$darkStyles('[data-ogsc] ').'</style>', $shell);
    } elseif ($theme === 'christmas') {
        $header = strtr($header, array($organic=>'https://suite.bsvnordstern.de/brand/headers/christmas-v1.png',
            'background-position:center'=>'background-position:right center', '#ffffff'=>'#f7f6ee', '#f4d638'=>'#ead8a4'));
    }
    if ($pride) {
        $shell .= '<tr data-brand-ribbon><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>';
        foreach (array('#e40303','#ff8c00','#ffed00','#008026','#004dff','#750787') as $color) {
            $shell .= '<td bgcolor="'.$color.'" width="16.666%" height="8" style="height:8px;font-size:0;line-height:0;">&nbsp;</td>';
        }
        $shell .= '</tr></table></td></tr>';
    }
    if ($theme !== 'football') {
        $url = 'https://suite.bsvnordstern.de/brand/themes/'.$theme.'-v'.$versions[$theme].'.png';
        $header .= '<tr><td align="center" style="padding:14px;background:'.$colors['surface'].';color:'.bsvClubEmailTextOn($colors['surface'], $colors['ink']).';font-size:12px;">'.
            '<img src="'.$url.'" alt="Saisonale BSV-Illustration" height="154" style="display:block;margin:auto;height:154px;max-width:100%;object-fit:contain;">'.
            ($theme === 'girls_day' ? '<br>Girls’ Day · KI-generierte Illustration · fiktive Fußballerinnen' : '').'</td></tr>';
    }
    $bg = $colors['background'];
    $foot = strtr(substr($template, $footer), array(
        '#092f20'=>$bg,
        '#d3dfd7'=>bsvClubEmailTextOn($bg, $colors['muted']),
        '#f4d638'=>bsvClubEmailTextOn($bg, $colors['accent']),
        '#ffffff'=>bsvClubEmailTextOn($bg, '#ffffff'),
    ));
    return $shell.$header.substr($template, $body, $footer - $body).$foot;
}

function bsvClubEmailDecorate($message,$key,$sponsors=null,$brand=null) {
    $template=@file_get_contents(__DIR__.'/club-email-template.html');if (!is_string($template)) return $message;
    $colors = bsvClubEmailColors($brand);
    $template = bsvClubEmailTheme($template, $colors, $brand['theme_key'] ?? null);
    $partnerColor = bsvClubEmailTextOn('#ffffff', $colors['panel']);
    $sponsorInk = bsvClubEmailTextOn($colors['surface'], $colors['ink']);
    $sponsorLink = bsvClubEmailTextOn($colors['surface'], $colors['panel']);
    $e=function($v){return htmlspecialchars((string)$v,ENT_QUOTES,'UTF-8');};
    $partners=$sponsors===null?bsvClubEmailSponsorSnapshot($key):array_slice(bsvClubEmailPartners($sponsors),0,4);
    $cells='';$text="\n\nUNSERE VEREINSSPONSOREN\n";
    foreach ($partners as $s) {$cells.='<td width="25%" align="center" valign="middle" style="padding:8px 4px;background:#ffffff;overflow-wrap:anywhere;"><a href="'.$e($s['website']).'" style="display:block;color:'.$partnerColor.';text-decoration:none;"><img src="'.$e($s['logo']).'" alt="'.$e($s['name']).'" width="'.$s['width'].'" height="'.$s['height'].'" style="display:block;width:100%;max-width:'.$s['width'].'px;height:auto;border:0;margin:0 auto 8px;"><span style="display:block;max-width:112px;margin:auto;font-size:11px;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'.$e($s['name']).'</span></a></td>';$text.=$s['name'].': '.$s['website']."\n";}
    $footer='<tr data-bsv-email-sponsors="club"><td class="bsv-email-sponsors" style="padding:24px;background:'.$colors['surface'].';color:'.$sponsorInk.';border-top:3px solid '.$colors['accent'].';text-align:center;"><h2 style="margin:0 0 14px;color:'.$sponsorLink.';font-size:20px;">Unsere Vereinssponsoren</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed;"><tr>'.$cells.'</tr></table><p style="margin:16px 0 0;font-size:13px;line-height:1.5;">Danke für eure Unterstützung! <a href="https://bsvnordstern.de/werbepartner" style="color:'.$sponsorLink.';font-weight:700;">Alle Vereinssponsoren ansehen →</a></p></td></tr>';
    $message['html']=strtr($template,array('{{TITLE}}'=>$e($message['subject']),'{{BODY}}'=>nl2br($e($message['text'])),'{{SPONSORS}}'=>$footer));
    $message['text'].=$text.'Danke für eure Unterstützung! Alle Vereinssponsoren: https://bsvnordstern.de/werbepartner';return $message;
}
function bsvClubEmailAlternative($message) {
    $boundary='bsv_'.bin2hex(random_bytes(16));
    return array('header'=>"MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"".$boundary."\"\r\n",
        'body'=>'--'.$boundary."\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n".$message['text']."\r\n--".$boundary."\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n".$message['html']."\r\n--".$boundary."--\r\n");
}
